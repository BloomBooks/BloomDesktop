using System;
using System.Collections.Generic;
using Bloom.Utils;

namespace Bloom.AiChat
{
    /// <summary>
    /// How the AI did the work between one of its messages and the next, in the form that the sidebar shows (see
    /// AiChatHow.tsx). It is only for the person: neither a transcript nor analytics has it.
    /// </summary>
    public class AiHow
    {
        /// <summary>How long that took. Null while it is going on.</summary>
        public double? seconds;
        public List<AiStep> steps = new List<AiStep>();
        public List<AiMadePictures> madePictures = new List<AiMadePictures>();

        /// <summary>Only for the last message of an answer: about the whole answer. Otherwise null.</summary>
        public AiTotals totals;
    }

    /// <summary>One use of a tool by the AI.</summary>
    public class AiStep
    {
        // A command can have a whole program in it.
        private const int kMaxLengthOfCommand = 4000;

        /// <summary>What it is for, in plain words, such as "Look at page 7.png".</summary>
        public string label;

        /// <summary>
        /// What exactly it does: a command, or the file or the address that a tool gets. Null if we do not know. Cut off
        /// if it is very long.
        /// </summary>
        public string command
        {
            get => _command;
            set =>
                _command =
                    value?.Length > kMaxLengthOfCommand
                        ? MiscUtils.TruncateSafely(value, kMaxLengthOfCommand) + "…"
                        : value;
        }
        private string _command;

        /// <summary>How long it ran. Null if we do not know.</summary>
        public double? seconds;

        /// <summary>What the skills are about that the AI reads with it. See AiActivity.GetSubjects.</summary>
        public List<string> skills = new List<string>();

        /// <summary>See AiPictureProgram.Find.</summary>
        public string pictureProgram;
    }

    /// <summary>One run of the AI Image Editor for the AI.</summary>
    public class AiMadePictures
    {
        /// <summary>The name of the model that made the pictures. Null if we do not know it.</summary>
        public string model;

        /// <summary>In US dollars. 0 if we do not know it.</summary>
        public double cost;
    }

    /// <summary>What a whole answer took.</summary>
    public class AiTotals
    {
        public double seconds;

        /// <summary>Such as "Claude Code".</summary>
        public string ai;

        /// <summary>The name of the model, or null if we do not know it.</summary>
        public string model;

        /// <summary>See AiAssistant.Thinking.</summary>
        public string thinking;

        /// <summary>What the model had to read anew, without what it still had from before. Null if we do not know.</summary>
        public long? tokensIn;
        public long? tokensOut;

        /// <summary>What the pictures cost, in US dollars.</summary>
        public double spent;
    }

    /// <summary>
    /// Records how the AI does one request, as it happens. Not safe for several threads.
    /// </summary>
    internal class AiHowRecorder
    {
        private readonly Func<DateTime> _getTime;
        private readonly DateTime _start;
        private readonly AiTotals _totals;
        private readonly Dictionary<string, (AiStep step, DateTime start)> _running =
            new Dictionary<string, (AiStep step, DateTime start)>();

        // What the AI does before it has said anything belongs to its first message.
        private AiHow _current = new AiHow();
        private DateTime _startOfCurrent;
        private string _textId;

        /// <param name="totals">has what we know about the AI</param>
        public AiHowRecorder(AiTotals totals, Func<DateTime> getTime)
        {
            _totals = totals;
            _getTime = getTime;
            _start = _startOfCurrent = getTime();
        }

        /// <summary>
        /// The AI is saying something. Returns the record that belongs to this message, which grows until the next one.
        /// </summary>
        /// <param name="textId">see IAiAssistantListener.OnText</param>
        public AiHow GetForText(string textId)
        {
            if (_textId != null && textId != _textId)
            {
                _current.seconds = GetSecondsSince(_startOfCurrent);
                _current = new AiHow();
                _startOfCurrent = _getTime();
            }
            _textId = textId;
            return _current;
        }

        /// <summary>The AI begins with a step.</summary>
        /// <param name="id">what EndStep will get, or null if nobody will tell us when it ends</param>
        public void BeginStep(string id, AiStep step)
        {
            _current.steps.Add(step);
            if (id != null)
                _running[id] = (step, _getTime());
        }

        /// <summary>A step has ended.</summary>
        public void EndStep(string id)
        {
            if (_running.Remove(id, out var running))
                running.step.seconds = GetSecondsSince(running.start);
        }

        /// <summary>The AI Image Editor has made pictures for the AI.</summary>
        public void AddPictures(AiMadePictures pictures)
        {
            _current.madePictures.Add(pictures);
            _totals.spent += pictures.cost;
        }

        /// <summary>The AI program tells how much the model has read and written for this request.</summary>
        public void SetTokens(long tokensIn, long tokensOut)
        {
            _totals.tokensIn = tokensIn;
            _totals.tokensOut = tokensOut;
        }

        /// <summary>The AI has finished, so its latest message gets the totals.</summary>
        public void End()
        {
            _current.seconds = GetSecondsSince(_startOfCurrent);
            _totals.seconds = GetSecondsSince(_start);
            _current.totals = _totals;
        }

        private double GetSecondsSince(DateTime start) =>
            Math.Round((_getTime() - start).TotalSeconds, 1);
    }
}
