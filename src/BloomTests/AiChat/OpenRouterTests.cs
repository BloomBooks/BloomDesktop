using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.AiChat;
using Bloom.Utils;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>Answers in place of OpenRouter what is left for a key.</summary>
    internal sealed class FakeOpenRouter : IDisposable
    {
        private readonly HttpListener _server = new HttpListener();
        private readonly string _originalUrl = OpenRouterClient.BaseUrl;

        /// <summary>The only key that it accepts.</summary>
        public string GoodKey = "good";

        /// <summary>What it answers about the key, and about the account. Null means that it refuses.</summary>
        public string Key = "{data:{}}";
        public string Account;

        public FakeOpenRouter()
        {
            var portFinder = new TcpListener(IPAddress.Loopback, 0);
            portFinder.Start();
            var url = "http://localhost:" + ((IPEndPoint)portFinder.LocalEndpoint).Port;
            portFinder.Stop();
            _server.Prefixes.Add(url + "/");
            _server.Start();
            OpenRouterClient.BaseUrl = url;
            Task.Run(() =>
            {
                while (true)
                    Answer(_server.GetContext());
            });
        }

        private void Answer(HttpListenerContext context)
        {
            var isGood = context.Request.Headers["Authorization"] == "Bearer " + GoodKey;
            var reply = context.Request.Url.AbsolutePath == "/key" ? Key : Account;
            if (!isGood)
                context.Response.StatusCode = 401;
            else if (reply == null)
                context.Response.StatusCode = 403;
            else
                context.Response.OutputStream.Write(Encoding.UTF8.GetBytes(reply));
            context.Response.Close();
        }

        public void Dispose()
        {
            OpenRouterClient.BaseUrl = _originalUrl;
            _server.Close();
        }
    }

    [TestFixture]
    public class OpenRouterTests
    {
        [TestCase(
            "{data:{limit:55,limit_remaining:4.5}}",
            "{data:{total_credits:241,total_usage:234}}",
            "key",
            false
        )]
        // Less of the account's credit is used, but it is less money.
        [TestCase(
            "{data:{limit:55,limit_remaining:10}}",
            "{data:{total_credits:10,total_usage:4}}",
            "account",
            false
        )]
        [TestCase(
            "{data:{limit:5,limit_remaining:0}}",
            "{data:{total_credits:20,total_usage:4}}",
            "key",
            true
        )]
        [TestCase(
            "{data:{limit:null}}",
            "{data:{total_credits:20,total_usage:20.1}}",
            "account",
            true
        )]
        // OpenRouter does not let every key see the account.
        [TestCase("{data:{limit:5,limit_remaining:1}}", null, "key", false)]
        [TestCase("{data:{limit:null}}", null, null, false)]
        public async Task GetCredit_TellsWhichOfTheTwoStopsTheWork(
            string key,
            string account,
            string runsOutFirst,
            bool isUsedUp
        )
        {
            using var openRouter = new FakeOpenRouter { Key = key, Account = account };
            var credit = await OpenRouterClient.GetCredit("good");
            Assert.That(
                (credit.problem, credit.RunsOutFirst, credit.IsUsedUp),
                Is.EqualTo(((string)null, runsOutFirst, isUsedUp))
            );
        }

        [Test]
        public async Task GetCredit_GivesTheAmounts()
        {
            using var openRouter = new FakeOpenRouter
            {
                // usage is of all time, so it does not go with the limit, which starts over.
                Key = "{data:{limit:5,limit_remaining:1.5,limit_reset:'daily',usage:400}}",
                Account = "{data:{total_credits:20,total_usage:12}}",
            };
            var credit = await OpenRouterClient.GetCredit("good");
            Assert.That(
                (credit.keyLimit, credit.keyLeft, credit.keyReset),
                Is.EqualTo(((double?)5, (double?)1.5, "daily"))
            );
            Assert.That((credit.accountTotal, credit.accountLeft), Is.EqualTo((20, 8)));
        }

        [TestCase("bad")]
        [TestCase("not\na key")]
        public async Task GetCredit_WrongKey(string key)
        {
            using var openRouter = new FakeOpenRouter();
            Assert.That((await OpenRouterClient.GetCredit(key)).problem, Is.EqualTo("wrongKey"));
        }

        [TestCase(null)]
        [TestCase("<html>Log in to the hotel's network</html>")]
        public async Task GetCredit_NoAnswerFromOpenRouter_DoesNotBlameTheKey(string answer)
        {
            using var openRouter = new FakeOpenRouter { Key = answer };
            Assert.That(
                (await OpenRouterClient.GetCredit("good")).problem,
                Is.EqualTo("unreachable")
            );
        }

        [TestCase("good", 1, true)]
        [TestCase("good", 0, false)]
        [TestCase("bad", 1, false)]
        public async Task SignIn_TellsWhetherTheKeyIsGoodForAnything(
            string key,
            int left,
            bool expected
        )
        {
            using var folder = new TemporaryFolder("OpenRouterTests-keys");
            using var openRouter = new FakeOpenRouter
            {
                Key = $"{{data:{{limit:5,limit_remaining:{left}}}}}",
            };
            ServiceKeyStore.FolderForTests = folder.FolderPath;
            try
            {
                ServiceKeyStore.Set(ServiceKeyStore.kOpenRouterName, key);
                Assert.That(
                    await new OpenRouterProgram().SignIn(
                        null,
                        "",
                        _ => { },
                        CancellationToken.None
                    ),
                    Is.EqualTo(expected)
                );
            }
            finally
            {
                ServiceKeyStore.FolderForTests = null;
            }
        }

        /// <summary>Answers about the key at once, with something that is not JSON, and about the account when told.</summary>
        private class SlowAboutTheAccount : HttpMessageHandler
        {
            public readonly TaskCompletionSource<HttpResponseMessage> Account =
                new TaskCompletionSource<HttpResponseMessage>();

            protected override Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancel
            ) =>
                request.RequestUri.AbsolutePath == "/api/v1/key"
                    ? Task.FromResult(
                        new HttpResponseMessage { Content = new StringContent("<html></html>") }
                    )
                    : Account.Task;
        }

        [Test]
        public async Task GetCredit_AnswerAboutTheKeyIsUseless_LeavesNoRequestBehind()
        {
            var original = OpenRouterClient.HttpClient;
            var openRouter = new SlowAboutTheAccount();
            using var client = new HttpClient(openRouter);
            OpenRouterClient.HttpClient = client;
            try
            {
                // All that can happen before the answer about the account happens inside this call.
                var credit = OpenRouterClient.GetCredit("good");
                Assert.That(credit.IsCompleted, Is.False, "it still waits for the other answer");

                openRouter.Account.SetResult(new HttpResponseMessage(HttpStatusCode.Forbidden));

                Assert.That((await credit).problem, Is.EqualTo("unreachable"));
            }
            finally
            {
                OpenRouterClient.HttpClient = original;
            }
        }
    }
}
