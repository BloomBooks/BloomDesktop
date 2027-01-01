using System;
using Bloom.Api;
using Bloom.Utils;

namespace Bloom.web.controllers
{
    class KeyboardingConfigApi
    {
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler.RegisterEndpointHandler(
                "keyboarding/useLongpress",
                (ApiRequest request) =>
                {
                    if (Program.RunningInConsoleMode)
                    {
                        // Nobody is typing, and there is no form to ask. (The processBook command
                        // loads editable pages, which ask this.)
                        request.ReplyWithText("false");
                        return;
                    }
                    try
                    {
                        //detect if some keyboarding system is active, e.g. KeyMan. If it is, don't enable LongPress
                        // TSF keeps the active input method per thread, so ask on the UI thread.
                        // UiThread.Current hands WinForms an Action, which it calls directly; a
                        // Func<bool> given to Control.Invoke would go through Delegate.DynamicInvoke,
                        // whose generated stub threw on ARM64 (BL-17067).
                        var usingInputProcessor = UiThread.Current.Invoke(() =>
                            InputProcessorDetector.IsInputProcessorActive()
                        );
                        request.ReplyWithText(usingInputProcessor ? "false" : "true");
                    }
                    catch (Exception error)
                    {
                        request.ReplyWithText("true"); // This is arbitrary. I don't know if it's better to assume keyman, or not.
                        NonFatalProblem.Report(
                            ModalIf.None,
                            PassiveIf.All,
                            "Error checking for keyman",
                            "",
                            error
                        );
                    }
                },
                handleOnUiThread: false
            );
        }
    }
}
