using Bloom.Utils;
using NUnit.Framework;

namespace BloomTests.Utils
{
    [TestFixture]
    public class PersonalDetailsTests
    {
        [TestCase("Write to ann.o'lee+b@mail.example.co.uk.", "Write to [email].")]
        [TestCase(
            @"Open C:\Users\Ann Lee\Documents\cat.htm",
            @"Open C:\Users\[user]\Documents\cat.htm"
        )]
        [TestCase("C:/Users/ann/x and /c/Users/ann/y", "C:/Users/[user]/x and /c/Users/[user]/y")]
        // As it is in JSON, or in a command.
        [TestCase(@"C:\\Users\\ann\\cat.htm", @"C:\\Users\\[user]\\cat.htm")]
        [TestCase(@"Look in C:\Users\ann please", @"Look in C:\Users\[user] please")]
        [TestCase("My key is sk-or-v1-0123456789abcdef0123, use it", "My key is [key], use it")]
        [TestCase(@"Error:\nsk-or-v1-0123456789abcdef0123", @"Error:\n[key]")]
        [TestCase("a risk-or-reward question", "a risk-or-reward question")]
        [TestCase("Meet @ 5 with 3 users/readers", "Meet @ 5 with 3 users/readers")]
        public void Remove_TakesOutEmailAndAccountName(string text, string expected)
        {
            Assert.That(PersonalDetails.Remove(text), Is.EqualTo(expected));
        }
    }
}
