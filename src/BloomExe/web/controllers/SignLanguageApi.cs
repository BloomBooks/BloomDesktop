using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.Edit;
using Bloom.SafeXml;
using Bloom.ToPalaso;
using Bloom.Utils;
using L10NSharp;
using SIL.Code;
using SIL.CommandLineProcessing;
using SIL.IO;
using SIL.Progress;
using SIL.Reporting;
using SIL.Windows.Forms.FileSystem;

namespace Bloom.web.controllers
{
    /// <summary>
    /// Handles API calls related to the Sign Language tool (mainly to video).
    /// </summary>
    public class SignLanguageApi
    {
        private readonly BookSelection _bookSelection;
        private readonly PageSelection _pageSelection;
        private bool _importedVideoIntoBloom;
        private const string noVideoClass = "bloom-noVideoSelected";

        public EditingView View { get; set; }
        public EditingModel Model { get; set; }

        private static string _ffmpeg;

        // This flag can be set (and read) on different threads, so we need to lock access to it.
        private bool _importCancelled;
        private object _cancelLock = new object();

        public SignLanguageApi(BookSelection bookSelection, PageSelection pageSelection)
        {
            _bookSelection = bookSelection;
            _pageSelection = pageSelection;
            DeactivateTime = DateTime.MaxValue; // no action needed on first activate.
        }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler
                .RegisterEndpointHandler(
                    "signLanguage/recordedVideo",
                    HandleRecordedVideoRequest,
                    true
                )
                .Measureable("Process recorded video");
            apiHandler
                .RegisterEndpointHandler("signLanguage/deleteVideo", HandleDeleteVideoRequest, true)
                .Measureable("Delete video");
            ;
            apiHandler.RegisterEndpointHandler(
                "signLanguage/chooseVideo",
                HandleChooseVideoRequest,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "signLanguage/processVideo",
                HandleProcessVideoRequest,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "signLanguage/cancelImportVideo",
                HandleCancelImportVideoRequest,
                false,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "signLanguage/getStats",
                HandleVideoStatisticsRequest,
                true
            );
        }

        public Book.Book CurrentBook
        {
            get { return _bookSelection.CurrentSelection; }
        }

        // Request from sign language tool, issued when a complete recording has been captured.
        // It is passed as a binary blob that is the actual content that needs to be made into
        // an mp4 file. (At this point we don't try to handle recordings too big for this approach.)
        // We make a file (with an arbitrary guid name) and attempt to make it the recording for the
        // first page element with class bloom-videoContainer.
        private void HandleRecordedVideoRequest(ApiRequest request)
        {
            lock (request)
            {
                var videoFolder = BookStorage.GetVideoDirectoryAndEnsureExistence(
                    CurrentBook.FolderPath
                );
                var fileName = GetNewVideoFileName();
                var path = Path.Combine(videoFolder, fileName);
                using (var rawVideo = TempFile.CreateAndGetPathButDontMakeTheFile())
                {
                    using (
                        var rawVideoOutput = RobustIO.GetFileStream(rawVideo.Path, FileMode.Create)
                    )
                    {
                        // Do NOT just get RawPostData and try to write it to a file; this
                        // typically runs out of memory for anything more than about 2min of video.
                        // (It write to a MemoryStream, and this seems to manage memory very badly.
                        // 66MB should not be a huge problem, but somehow it is.)
                        using (var rawVideoInput = request.RawPostStream)
                        {
                            rawVideoInput.CopyTo(rawVideoOutput);
                        }
                    }
                    // The output stream should be closed before trying to access the newly written file.
                    SaveVideoFile(path, rawVideo.Path);
                }

                var relativePath = BookStorage.GetVideoFolderName + Path.GetFileName(path);
                request.ReplyWithText(
                    UrlPathString.CreateFromUnencodedString(relativePath).UrlEncodedForHttpPath
                );
            }
        }

        /// <summary>
        /// Save the video file, first processing it with ffmpeg (if possible) to convert the data to a more
        /// common and more compressed format (h264 instead of vp8) and to insert keyframes every half second.
        /// Processing with ffmpeg also has the effect of setting the duration value for the video as a whole,
        /// something which is sadly lacking in the video data coming directly from mozilla browser code.
        /// If ffmpeg is not available, then the file is stored exactly as it comes from the api call.
        /// </summary>
        /// <remarks>
        /// Explicitly setting the frame rate to 30 fps is needed for Geckofx60.  The raw file that comes
        /// directly from the javascript objects claims to be at 1000fps.  This is perhaps due to the high
        /// speed video cameras that claim up to that frame rate.  I can't figure out how to change the frame
        /// rate in javascript.  The video track already claims to be at 30 fps even though the raw file
        /// claims to be at 1000fps.  Interestingly, setting the frame rate explicitly speeds up ffmpeg
        /// processing to what it was with Geckofx45 instead of being much slower.
        /// See https://issues.bloomlibrary.org/youtrack/issue/BL-7934.
        /// </remarks>
        private static void SaveVideoFile(string path, string rawVideoPath)
        {
            var length = new FileInfo(rawVideoPath).Length;
            var seconds = (int)(length / 312500); // we're asking for 2.5mpbs, which works out to 312.5K bytes per second.
            if (!string.IsNullOrEmpty(FfmpegProgram))
            {
                // -hide_banner = don't write all the version and build information to the console
                // -y = always overwrite output file
                // -v 16 = verbosity level reports only errors, including ones that can be recovered from
                // -i <path> = specify input file
                // -r 30 = set frame rate to 30 fps
                // -force_key_frames "expr:gte(t,n_forced*0.5)" = insert keyframe every 0.5 seconds in the output file
                var parameters =
                    $"-hide_banner -y -v 16 -i \"{rawVideoPath}\" -r 30 -force_key_frames \"expr:gte(t,n_forced*0.5)\" \"{path}\"";
                // On slowish machines, this compression seems to take about 1/5 as long as the video took to record.
                // Allowing for some possibly being slower still, we're basing the timeout on half the length of the video,
                // plus a minute to be sure.
                var result = CommandLineRunner.Run(
                    FfmpegProgram,
                    parameters,
                    "",
                    seconds / 2 + 60,
                    new NullProgress()
                );
                var msg = string.Empty;
                if (result.DidTimeOut)
                {
                    msg = LocalizationManager.GetString(
                        "EditTab.Toolbox.SignLanguage.Timeout",
                        "The initial processing of the video file timed out after one minute.  The raw video output will be stored."
                    );
                }
                else
                {
                    var output = result.StandardError;
                    if (!string.IsNullOrWhiteSpace(output))
                    {
                        // Even though it may be possible to recover from the error, we'll just notify the user and use the raw vp8 output.
                        var format = LocalizationManager.GetString(
                            "EditTab.Toolbox.SignLanguage.VideoProcessingError",
                            "Error output from ffmpeg trying to produce {0}: {1}{2}The raw video output will be stored.",
                            "{0} is the path to the video file, {1} is the error message from the ffmpeg program, and {2} is a newline character"
                        );
                        msg = string.Format(format, path, output, Environment.NewLine);
                    }
                }
                if (!string.IsNullOrEmpty(msg))
                {
                    Logger.WriteEvent(msg);
                    ErrorReport.NotifyUserOfProblem(msg);
                    RobustFile.Copy(rawVideoPath, path, true); // use the original, hoping it's better than nothing.
                }
            }
            else
            {
                RobustFile.Copy(rawVideoPath, path, true);
            }
        }

        public static string FfmpegProgram
        {
            get
            {
                if (string.IsNullOrEmpty(_ffmpeg))
                {
                    _ffmpeg = MiscUtils.FindFfmpegProgram();
                }

                return _ffmpeg;
            }
        }

        /// <summary>
        /// Runs ffmpeg -i on the given video file and returns the output (which ffmpeg writes to stderr).
        /// Returns an empty string if ffmpeg is unavailable or times out.
        /// </summary>
        internal static string GetVideoCharacteristicsOutput(string videoFilePath)
        {
            if (string.IsNullOrEmpty(FfmpegProgram))
                return string.Empty;
            // ffmpeg writes its file info to stderr even with -i alone; -hide_banner reduces noise.
            var parameters = $"-hide_banner -i \"{videoFilePath}\"";
            var result = CommandLineRunner.Run(
                FfmpegProgram,
                parameters,
                "",
                60,
                new NullProgress()
            );
            if (result.DidTimeOut)
                return string.Empty;
            return result.StandardError ?? string.Empty;
        }

        /// <summary>
        /// What ReencodeVideoIfNeeded must do to an imported video, as worked out by PlanVideoReencode.
        /// </summary>
        internal class VideoReencodePlan
        {
            /// <summary>The ffmpeg arguments that write the processed video to the temporary path.</summary>
            public string Parameters;

            /// <summary>The video's length, which ffmpeg's progress reports are measured against.</summary>
            public TimeSpan Duration;

            /// <summary>Whether the video has a sound track.</summary>
            public bool HasAudio;

            /// <summary>
            /// True when the original's codec cannot be played (anything but H.264, VP8, VP9 or AV1), so
            /// the re-encoded video must replace it even when it comes out larger.
            /// </summary>
            public bool MustChangeCodec;

            /// <summary>
            /// Whether the re-encoded video should replace the original, given both files' sizes. Normally
            /// it should not if re-encoding made the file larger. A video that had to change codec is kept
            /// even when larger: H.264 is often bigger than the original (HEVC especially) at the same
            /// quality, and the original would not play.
            /// </summary>
            public bool ReencodedVideoReplacesOriginal(long originalLength, long reencodedLength)
            {
                return MustChangeCodec || reencodedLength <= originalLength;
            }
        }

        /// <summary>
        /// The video codecs, as ffmpeg names them, that Chromium (and so Bloom Player and Bloom Reader)
        /// plays. An imported video in any other codec is re-encoded to H.264. (AV1 plays, but our
        /// reduced ffmpeg can't decode it anyway; VP8 and VP9 videos are never re-encoded.)
        /// </summary>
        private static readonly HashSet<string> ChromiumPlayableVideoCodecs = new HashSet<string>
        {
            "h264",
            "vp8",
            "vp9",
            "av1",
        };

        /// <summary>
        /// The ffmpeg options with which Bloom re-encodes a video to H.264, both on import and when it
        /// trims a video for publishing:
        /// -crf 23 = the quality for constant quality mode (from -1 to 63) (default -1)
        /// -preset medium = the encoding preset (cf. x264 --fullhelp) (default "medium")
        /// -bufsize 100000k = the ratecontrol buffer size, twice -maxrate
        /// -maxrate 50000k = the maximum bitrate, used for VBV together with bufsize
        /// -force_key_frames "expr:gte(t,n_forced*0.5)" = a keyframe every half second
        /// </summary>
        private const string H264EncodeOptions =
            "-c:v libx264 -crf 23 -preset medium -pix_fmt yuv420p -bufsize 100000k -maxrate 50000k -force_key_frames \"expr:gte(t,n_forced*0.5)\"";

        /// <summary>
        /// Works out from ffmpeg's description of a video (<paramref name="ffmpegOutput"/>, the output of
        /// GetVideoCharacteristicsOutput) whether the imported video at <paramref name="videoFilePath"/>
        /// needs re-encoding: dimensions too large or odd, bad fps, a codec that Bloom Player can't play
        /// (such as HEVC), or sound when we have sign language in use. Returns the plan for writing the processed
        /// video to <paramref name="tempPath"/>, or null when the video can be used as it is (or when its
        /// description can't be understood, or it is a webm file, which we don't re-encode).
        /// </summary>
        internal static VideoReencodePlan PlanVideoReencode(
            string ffmpegOutput,
            string videoFilePath,
            string tempPath,
            bool hasSignLanguage
        )
        {
            var hasAudio = Regex.IsMatch(ffmpegOutput, "Stream #.*: Audio: ");
            var duration = GetVideoDuration(ffmpegOutput);
            if (duration == TimeSpan.Zero)
            {
                return null;
            }
            var matchVideoSettings = Regex.Matches(
                ffmpegOutput,
                "Stream #.*: Video: ([A-Za-z0-9]+)[, ].*, ([0-9]+)x([0-9]+)[, ].*, ([0-9.]+) fps, "
            );
            if (matchVideoSettings.Count == 0)
                return null;

            var match = matchVideoSettings[0];
            var encodedCodec = match.Groups[1].Value.ToLowerInvariant();
            if (
                encodedCodec == "vp8"
                || encodedCodec == "vp9"
                || Path.GetExtension(videoFilePath).ToLowerInvariant() == ".webm"
            )
            {
                // We're not trying to re-encode webm files at this point.
                return null;
            }
            // Chromium-based players (Bloom Player, Bloom Reader) can't reliably play any other codec, such as
            // HEVC (H.265), which many phones record by default, or the older MPEG-4 Part 2, so any other
            // video is re-encoded to H.264 whatever its size (BL-17114). (A codec our ffmpeg can't decode
            // fails to re-encode, and the original is kept.)
            var mustChangeCodec = !ChromiumPlayableVideoCodecs.Contains(encodedCodec);
            var width = int.Parse(match.Groups[2].Value);
            var height = int.Parse(match.Groups[3].Value);
            if (IsRotated90Degrees(ffmpegOutput))
            {
                var temp = width;
                width = height;
                height = temp;
            }
            var fps = double.Parse(match.Groups[4].Value, CultureInfo.InvariantCulture);
            var fixFps = false;
            // what is a good minimum/maximum for fps?  Is there a good minimum to check?  We really
            // want to check for an invalid value, and keep the original if it's valid, and in a range
            // that the computer hardware can handle.  Newer displays can go above 60fps, but I'm not
            // sure that there would be any benefit to having a sign language video at a higher frame
            // rate than 60fps.  And we're trying to minimize file sizes here.
            if (fps > 60 || fps == 0)
            {
                fixFps = true;
            }

            var maxSmallDimension = 576; // default value for ffmpeg, which is a good balance of quality and size [matches PAL variant of SD]

            // ih = input height, iw = input width.  A negative number indicates the dimension should
            // be calculated to preserve the aspect ratio.  -2 keeps the dimension size divisible by 2.
            // The trunc() function is used to ensure the other output dimension is even.
            // The h.264 encoder requires even dimensions, and some videos have odd dimensions.
            // (Having dimension evenly divisible by 16 would be even better for h.264, but we
            // want to keep the video scaled as close as possible to the original sizes.
            string videoScale = $"scale=-2:trunc(ih/2)*2";
            var fixSize = false;
            if (width >= height)
            {
                // if the video is landscape (or square), we need to check the height.
                if (height > maxSmallDimension)
                {
                    // scale the height to maxSmallDimension, and scale the width to preserve
                    // the aspect ratio.
                    videoScale = $"scale=-2:trunc({maxSmallDimension}/2)*2";
                    fixSize = true;
                }
            }
            else
            {
                // if the video is portrait, we need to check the width.
                if (width > maxSmallDimension)
                {
                    // scale the width to maxSmallDimension, and scale the height to preserve
                    // the aspect ratio.
                    videoScale = $"scale=trunc({maxSmallDimension}/2)*2:-2";
                    fixSize = true;
                }
                else
                {
                    // Ensure even dimensions for h.264 encoding, preserving the aspect ratio.
                    // We base this on the width, since it is the smaller dimension.
                    videoScale = $"scale=trunc(iw/2)*2:-2";
                }
            }
            // Check whether we need to ensure even output dimensions as required for h.264 encoding.
            if (height % 2 != 0 || width % 2 != 0)
                fixSize = true;

            var soundFlag = "";
            if (hasSignLanguage && hasAudio)
                soundFlag = "-an"; // remove all audio
            else if (hasAudio)
                soundFlag = "-c:a copy"; // keeps audio in original format without re-encoding needed

            var parameters = string.Empty;
            if (fixFps)
                parameters = // handles fixing size and sound as well as fps
                    $"-hide_banner -y -i \"{videoFilePath}\" -progress pipe:1 {H264EncodeOptions} {soundFlag} -vf \"{videoScale},fps=fps=25\" \"{tempPath}\"";
            else if (fixSize || mustChangeCodec)
                parameters = // handles fixing sound as well as size or codec
                    $"-hide_banner -y -i \"{videoFilePath}\" -progress pipe:1 {H264EncodeOptions} {soundFlag} -vf \"{videoScale}\" \"{tempPath}\"";
            else if (hasSignLanguage && hasAudio)
                parameters =
                    $"-hide_banner -y -i \"{videoFilePath}\" -progress pipe:1 -c copy -an \"{tempPath}\"";

            if (string.IsNullOrEmpty(parameters))
                return null;
            return new VideoReencodePlan
            {
                Parameters = parameters,
                Duration = duration,
                HasAudio = hasAudio,
                MustChangeCodec = mustChangeCodec,
            };
        }

        /// <summary>
        /// If the imported video at <param name="videoFilePath"/> needs re-encoding (see PlanVideoReencode),
        /// this re-encodes it in place using the same ffmpeg settings as recorded videos. It does nothing if
        /// ffmpeg is unavailable.
        /// </summary>
        private void ReencodeVideoIfNeeded(string videoFilePath, WebSocketProgress progress)
        {
            if (string.IsNullOrEmpty(FfmpegProgram))
            {
                return;
            }
            var hasSignLanguage = !string.IsNullOrEmpty(
                CurrentBook?.CollectionSettings?.SignLanguageTag
            );

            var ffmpegOutput = GetVideoCharacteristicsOutput(videoFilePath);
            if (string.IsNullOrWhiteSpace(ffmpegOutput))
            {
                return;
            }

            // ffmpeg writes to a file of its own in the system temp folder; on success we copy it over
            // the original.
            var tempPath = BloomTemp.TempFileUtils.GetTempFilepathWithExtension(".mp4");
            var plan = PlanVideoReencode(ffmpegOutput, videoFilePath, tempPath, hasSignLanguage);
            if (plan == null)
            {
                // Nothing needs to be done, so just report 100% progress and return.
                progress.SendPercent(100);
                return;
            }
            var duration = plan.Duration;
            lock (_cancelLock)
            {
                // This is rather unlikely, but possible.
                if (_importCancelled)
                {
                    RobustFile.Delete(tempPath);
                    return;
                }
            }

            try
            {
                var seconds = (int)duration.TotalSeconds;
                var succeeded = ReencodeVideo(
                    videoFilePath,
                    progress,
                    duration,
                    plan.Parameters,
                    seconds
                );
                if (!succeeded)
                    return; // leave original in place if cancelled or failed.
                // Sanity check to ensure that the output file is not larger than the original
                // (unless the codec had to change; see ReencodedVideoReplacesOriginal).
                var infoOld = new FileInfo(videoFilePath);
                var infoNew = new FileInfo(tempPath);
                if (!plan.ReencodedVideoReplacesOriginal(infoOld.Length, infoNew.Length))
                {
                    // Processing increased the size.  This is bad.
                    if (hasSignLanguage && plan.HasAudio)
                    {
                        // We still need to strip the audio regardless.  That shouldn't make the file larger since we're
                        // just copying the video stream and removing the audio stream.
                        var parameters =
                            $"-hide_banner -y -i \"{videoFilePath}\" -progress pipe:1 -c copy -an \"{tempPath}\"";
                        var succeeded2 = ReencodeVideo(
                            videoFilePath,
                            progress,
                            duration,
                            parameters,
                            seconds
                        );
                        if (!succeeded2)
                            return; // keep original file if failed or cancelled.
                    }
                    else
                    {
                        progress.SendPercent(100);
                        return; // keep original file, since the re-encoded version is bigger than the original.
                    }
                }
                RobustFile.Copy(tempPath, videoFilePath, true);
                progress.SendPercent(100);
            }
            finally
            {
                if (RobustFile.Exists(tempPath))
                    RobustFile.Delete(tempPath);
            }
        }

        /// <summary>
        /// Re-encode a video file using ffmpeg with the given parameters.
        /// </summary>
        /// <returns>false if the process fails or is cancelled, true if it succeeds</returns>
        private bool ReencodeVideo(
            string videoFilePath,
            WebSocketProgress progress,
            TimeSpan duration,
            string parameters,
            int seconds
        )
        {
            var start = DateTime.Now;
            var result = CommandLineRunner.Run(
                FfmpegProgram,
                parameters,
                null,
                "",
                seconds + 60,
                new NullProgress(),
                (line) => ReportProgressAction(line, duration, progress)
            );
            var finish = DateTime.Now;
            lock (_cancelLock)
            {
                if (_importCancelled)
                {
                    return false; // leave original in place
                }
            }
            Debug.WriteLine(
                $"ffmpeg re-encoding video took {(finish - start)}; timeout was set to {seconds + 60} seconds"
            );
            if (result.DidTimeOut || result.ExitCode != 0)
            {
                Logger.WriteEvent(
                    $"ReencodeVideoIfNeeded: ffmpeg issue for {videoFilePath}: exit code={result.ExitCode}; stderr= {result.StandardError}"
                );
                progress.SendPercent(100);
                return false; // leave original in place
            }
            return true;
        }

        private static bool IsRotated90Degrees(string ffmpegOutput)
        {
            return Regex.IsMatch(ffmpegOutput, "displaymatrix: rotation of -*90\\.00 degrees");
        }

        private static void ReportProgressAction(
            string fromStdout,
            TimeSpan duration,
            WebSocketProgress progress
        )
        {
            if (fromStdout.StartsWith("out_time=", StringComparison.Ordinal))
            {
                var timeStr = fromStdout.Substring(9);
                if (TimeSpan.TryParse(timeStr, out var time))
                {
                    var percent = (int)(100 * time.TotalMilliseconds / duration.TotalMilliseconds);
                    progress.SendPercent(Math.Min(percent, 100));
                }
            }
        }

        /// <summary>
        /// The length of a video, read from ffmpeg's description of it (the output of
        /// GetVideoCharacteristicsOutput), or zero when the description gives none.
        /// </summary>
        internal static TimeSpan GetVideoDuration(string ffmpegOutput)
        {
            var matchDuration = Regex.Matches(
                ffmpegOutput,
                "Duration: ([0-9]+:[0-9][0-9]:[0-9][0-9]\\.[0-9]+), "
            );
            if (matchDuration.Count == 0)
                return TimeSpan.Zero;
            var match = matchDuration[0];
            if (TimeSpan.TryParse(match.Groups[1].Value, out var duration))
                return duration;
            return TimeSpan.Zero;
        }

        // Request from sign language tool to choose a video file to import.
        private void HandleChooseVideoRequest(ApiRequest request)
        {
            // Run as fire-and-forget on a new thread so the API request returns immediately
            // while the file dialog (and any subsequent re-encoding) runs without blocking
            // the API handler.
            var thread = new System.Threading.Thread(ChooseVideo);
            thread.Start();
            request.PostSucceeded();
        }

        private void ChooseVideo()
        {
            string path = null;
            View.Invoke(
                (Action)(
                    () =>
                    {
                        var videoFiles = LocalizationManager.GetString(
                            "EditTab.Toolbox.SignLanguage.FileDialogVideoFiles",
                            "Video files"
                        );
                        // If this filter ever changes, other places dependent on mp4 as an extension
                        // may also need to change.
                        var filter = $"{videoFiles} (*.mp4)|*.mp4";
                        // Allow experimentation with other video types: see BL-13849.
                        if ((Control.ModifierKeys & Keys.Control) == Keys.Control)
                            filter = $"{videoFiles}|*.mp4;*.webm";
                        using (var dlg = new MiscUI.BloomOpenFileDialog { Filter = filter })
                        {
                            var result = dlg.ShowDialog();
                            if (result == DialogResult.OK)
                                path = dlg.FileName;
                        }
                    }
                )
            );
            dynamic chooseResult = new DynamicJson();
            chooseResult.success = !string.IsNullOrEmpty(path);
            chooseResult.path = path;
            BloomWebSocketServer.Instance?.SendBundle(
                "signLanguage",
                "chooseVideo-results",
                chooseResult
            );
        }

        // Request from sign language tool to copy and process a selected video file.
        private void HandleProcessVideoRequest(ApiRequest request)
        {
            lock (_cancelLock)
            {
                _importCancelled = false;
            }
            var path = request.GetParamOrNull("sourcePath");
            // Run the (potentially slow) ffmpeg processing on a new thread as fire-and-forget
            // so the API request can return immediately.  Results are sent via WebSocket.
            var thread = new System.Threading.Thread(() => ProcessVideo(path));
            thread.IsBackground = true;
            thread.Start();
            request.PostSucceeded();
        }

        private void ProcessVideo(string path)
        {
            var progress = new WebSocketProgress(BloomWebSocketServer.Instance, "progress");
            dynamic processResult = new DynamicJson();
            try
            {
                if (!string.IsNullOrEmpty(path))
                {
                    using (PerformanceMeasurement.Global.Measure("Import Video", path))
                    {
                        _importedVideoIntoBloom = true;
                        // Copy and convert the video in the temp folder, so an import that fails or
                        // is cancelled never leaves a file in the book (BL-17056).
                        using (var workingCopy = TempFile.WithExtension(Path.GetExtension(path)))
                        {
                            RobustFile.Copy(path, workingCopy.Path, true);
                            ReencodeVideoIfNeeded(workingCopy.Path, progress); // may be very slow for large videos.
                            lock (_cancelLock)
                            {
                                if (_importCancelled)
                                {
                                    _importedVideoIntoBloom = false;
                                    // Cancelling the import is not really a failure as such, but gets reported
                                    // the same way to the sign language tool.
                                    ReportProcessingFailure(processResult);
                                    return;
                                }
                            }
                            var newVideoPath = Path.Combine(
                                BookStorage.GetVideoDirectoryAndEnsureExistence(
                                    CurrentBook.FolderPath
                                ),
                                GetNewVideoFileName(Path.GetExtension(path))
                            ); // Use a new name to defeat caching.
                            try
                            {
                                RobustFile.Copy(workingCopy.Path, newVideoPath);
                            }
                            catch (Exception)
                            {
                                // A large video can fail partway, e.g. when the disk fills up. Then
                                // freeing the space at once matters to the user. If Windows refuses
                                // the delete too, the unused-video cleanup will try again later.
                                try
                                {
                                    RobustFile.Delete(newVideoPath);
                                }
                                catch (Exception) { }
                                throw;
                            }
                            progress.SendPercent(100);
                            var relativePath =
                                BookStorage.GetVideoFolderName + Path.GetFileName(newVideoPath);
                            processResult.success = true;
                            processResult.importedPath = UrlPathString
                                .CreateFromUnencodedString(relativePath)
                                .UrlEncodedForHttpPath;
                            BloomWebSocketServer.Instance?.SendBundle(
                                "signLanguage",
                                "processVideo-results",
                                processResult
                            );
                        }
                    }
                }
                else
                {
                    ReportProcessingFailure(processResult);
                }
            }
            catch (Exception e)
            {
                Logger.WriteEvent(
                    $"SignLanguageApi.ProcessVideo: exception processing video {path}: {e.Message}"
                );
                _importedVideoIntoBloom = false;
                ReportProcessingFailure(processResult);
            }
            finally
            {
                progress.Finished();
            }
        }

        private static void ReportProcessingFailure(dynamic processResult)
        {
            processResult.success = false;
            processResult.importedPath = string.Empty;
            BloomWebSocketServer.Instance?.SendBundle(
                "signLanguage",
                "processVideo-results",
                processResult
            );
        }

        private void HandleCancelImportVideoRequest(ApiRequest request)
        {
            lock (_cancelLock)
            {
                _importCancelled = true;
            }
            request.PostSucceeded();
            // We don't know the process that is running ffmpeg, so we have to look for a
            // child process with the name "ffmpeg" and kill it.  It is extremely unlikely
            // that more than one child ffmpeg processes will be running.  (I can't think
            // of a way we could have multiple ffmpeg processes running at the same time.)
            // There's no way to distinguish between processes with the same process name:
            // we'll just kill the first "ffmpeg" we find and quit.
            foreach (var proc in MiscUtils.GetChildProcesses())
            {
                try
                {
                    if (proc.ProcessName.ToLowerInvariant() == "ffmpeg")
                    {
                        proc.Kill();
                        break;
                    }
                }
                catch
                { /*ignore*/
                }
                finally
                {
                    proc.Dispose();
                }
            }
        }

        // Request from sign language tool to delete the selected video.
        private void HandleDeleteVideoRequest(ApiRequest request)
        {
            lock (request)
            {
                string videoPath;
                decimal[] dummy;
                if (!GetVideoDetailsFromRequest(request, true, out videoPath, out dummy))
                    return; // request.Failed was called inside the above method

                var label = LocalizationManager.GetString(
                    "EditTab.Toolbox.SignLanguage.SelectedVideo",
                    "The selected video",
                    "Appears in the context \"X will be moved to the recycle bin\""
                );
                if (!ConfirmRecycleDialog.JustConfirm(label))
                {
                    request.ReplyWithText("canceled");
                    return;
                }

                ConfirmRecycleDialog.Recycle(videoPath);
                request.ReplyWithText("deleted");
            }
        }

        private void HandleVideoStatisticsRequest(ApiRequest request)
        {
            if (request.HttpMethod != HttpMethods.Get)
                throw new ApplicationException(request.LocalPath() + " only implements 'get'");
            lock (request)
            {
                string videoFilePath;
                decimal[] timings;
                if (!GetVideoDetailsFromRequest(request, false, out videoFilePath, out timings))
                    return; // request.Failed was called inside the above method

                if (!RobustFile.Exists(videoFilePath))
                {
                    request.Failed("Cannot find video file (" + videoFilePath + ")");
                    return;
                }

                if (string.IsNullOrEmpty(FfmpegProgram))
                {
                    request.Failed("Cannot find ffmpeg program");
                    return;
                }

                var fileInfo = new FileInfo(videoFilePath);
                var sizeInBytes = fileInfo.Length;

                var output = RunFfmpegOnVideoToGetStatistics(request, videoFilePath);

                var statistics = ParseFfmpegStatistics(output, sizeInBytes);
                statistics.Add("startSeconds", timings[0].ToString("F1"));
                statistics.Add("endSeconds", timings[1].ToString("F1"));
                request.ReplyWithJson(statistics);
            }
        }

        // Run ffmpeg on the file to get statistics.
        // request is an optional parameter, the method works fine with it set to null.
        private static string RunFfmpegOnVideoToGetStatistics(
            ApiRequest request,
            string videoFilePath
        )
        {
            // -hide_banner = don't write all the version and build information to the console
            // -i <path> = specify input file
            var parameters = $"-hide_banner -i \"{videoFilePath}\"";
            var result = CommandLineRunner.Run(
                FfmpegProgram,
                parameters,
                "",
                60,
                new NullProgress()
            );
            if (result.DidTimeOut)
            {
                request?.Failed("ffmpeg timed out getting video statistics");
                return string.Empty;
            }

            var output = result.StandardError;
            if (string.IsNullOrWhiteSpace(output))
            {
                request?.Failed("ffmpeg failed to get video statistics");
                return string.Empty;
            }

            return output;
        }

        private static Dictionary<string, object> ParseFfmpegStatistics(
            string output,
            long sizeInBytes
        )
        {
            // The RegExes in the individual ParseX methods are mostly from:
            // https://jasonjano.wordpress.com/2010/02/09/a-simple-c-wrapper-for-ffmpeg/

            var statistics = new Dictionary<string, object>();

            ParseDuration(output, statistics);
            ParseFileSize(sizeInBytes, statistics);
            ParseFrameSize(output, statistics);
            ParseFramesPerSecond(output, statistics);
            ParseMegabitsPerSecond(output, statistics);
            ParseForAudioStream(output, statistics);
            ParseFileFormat(output, statistics);

            return statistics;
        }

        private static void ParseDuration(string output, IDictionary<string, object> statistics)
        {
            var re = new Regex("[D|d]uration:.((\\d|:|\\.)+)");
            var match = re.Match(output);
            if (!match.Success)
            {
                statistics.Add("duration", "unknown");
                return;
            }
            var duration = match.Groups[1].Value;
            // put out MM:SS.T or (if it's really long) HH:MM:SS.T
            statistics.Add(
                "duration",
                duration.Substring(0, 3) == "00:"
                    ? duration.Substring(3, 7)
                    : duration.Substring(0, 10)
            );
        }

        private static void ParseFileSize(long sizeInBytes, IDictionary<string, object> statistics)
        {
            var sizeInMb = ConvertBytesToMegabyteString(sizeInBytes);
            if (!string.IsNullOrEmpty(sizeInMb))
            {
                statistics.Add("fileSize", sizeInMb + " MB");
            }
        }

        private static string ConvertBytesToMegabyteString(long sizeInBytes)
        {
            const decimal mbConversion = 1048576M; // 1024 x 1024
            var sizeInMb = sizeInBytes / mbConversion;
            // Shown to the user as-is, so it uses their number format.
            return sizeInMb.ToString("F1", UserCulture.Current);
        }

        private static void ParseFrameSize(string output, IDictionary<string, object> statistics)
        {
            var re = new Regex("(\\d{2,4})x(\\d{2,4})");
            var match = re.Match(output);
            if (!match.Success)
                return;
            int width,
                height;
            int.TryParse(match.Groups[1].Value, out width);
            int.TryParse(match.Groups[2].Value, out height);
            // put out www x hhh
            statistics.Add("frameSize", $"{width} x {height}");
        }

        private static void ParseFramesPerSecond(
            string output,
            IDictionary<string, object> statistics
        )
        {
            var re = new Regex(", (\\d{2,3})(\\.\\d{2,3}){0,1} fps");
            var match = re.Match(output);
            if (!match.Success)
                return;
            var fps = match.Value;
            statistics.Add(
                "framesPerSecond",
                fps.Substring(2).ToUpper(CultureInfo.CurrentUICulture)
            );
        }

        private static void ParseMegabitsPerSecond(
            string output,
            IDictionary<string, object> statistics
        )
        {
            var re = new Regex("Stream #.*: Video: .*, ([0-9]+) kb/s, [0-9.]+ fps, ");
            var match = re.Match(output);
            if (!match.Success)
            {
                var re2 = new Regex("Duration: .* bitrate: ([0-9]+) kb/s");
                match = re2.Match(output);
                if (!match.Success)
                    return;
            }
            var kbps = match.Groups[1].Value;
            var fmbps = double.Parse(kbps, CultureInfo.InvariantCulture) / 1000.0;
            // Shown to the user as-is, so it uses their number format.
            statistics.Add(
                "megabitsPerSecond",
                fmbps.ToString("F2", UserCulture.Current) + " Mb/s"
            );
        }

        private static void ParseForAudioStream(
            string output,
            IDictionary<string, object> statistics
        )
        {
            var re = new Regex("Stream #.*: Audio: ");
            var match = re.Match(output);
            statistics.Add("hasAudio", match.Success.ToString().ToLowerInvariant());
        }

        private static void ParseFileFormat(string output, IDictionary<string, object> statistics)
        {
            var re = new Regex("[V|v]ideo: ([A-Za-z0-9]+)[, ]");
            var match = re.Match(output);
            if (!match.Success)
                return;
            statistics.Add(
                "fileFormat",
                match.Groups[1].Value.ToUpper(CultureInfo.CurrentUICulture)
            );
        }

        internal bool WarnIfVideoCantChange(string videoFilePath)
        {
            if (!View.CheckIfLockedAndWarn(videoFilePath))
                return true;
            return false;
        }

        private bool GetVideoDetailsFromRequest(
            ApiRequest request,
            bool forEditing,
            out string videoFilePath,
            out decimal[] timings
        )
        {
            var fileName = request.Parameters.Get("source");
            timings = new[] { 0.0m, 0.0m };

            string rawTimings = UrlPathString
                .CreateFromUrlEncodedString(request.Parameters.Get("timings"))
                .NotEncoded; // UrlPathString used only for decoding

            videoFilePath = Path.Combine(CurrentBook.FolderPath, fileName);
            // Some callers need this file to exist, others don't, but decoding is required for all.
            if (
                !RobustFile.Exists(videoFilePath)
                && Regex.IsMatch(fileName, "%[0-9A-Fa-f][0-9A-Fa-f]")
            )
            {
                videoFilePath = Path.Combine(
                    CurrentBook.FolderPath,
                    UrlPathString.CreateFromUrlEncodedString(fileName).NotEncoded
                ); // UrlPathString used only for decoding
            }

            if (forEditing && WarnIfVideoCantChange(videoFilePath))
            {
                request?.Failed("editing not allowed");
                return false;
            }

            ConvertRawTimingsToDecimalArray(rawTimings, timings);
            return true;
        }

        private static void ConvertRawTimingsToDecimalArray(string rawTimings, decimal[] timings)
        {
            if (string.IsNullOrEmpty(rawTimings))
                return; // do nothing. timings array will hold default values
            if (rawTimings.StartsWith("t=", StringComparison.Ordinal))
                rawTimings = rawTimings.Substring(2);
            var timingArray = rawTimings.Split(',');
            timings[0] = Convert.ToDecimal(timingArray[0], CultureInfo.InvariantCulture);
            if (timingArray.Length > 1)
            {
                timings[1] = Convert.ToDecimal(timingArray[1], CultureInfo.InvariantCulture);
            }
        }

        public static string StripTimingFromVideoUrl(string videoUrl, out string timings)
        {
            var baseUri = new Uri("https://bloomlibrary.org"); // only used to get Uri class to function properly.
            var videoUri = new Uri(baseUri, videoUrl);
            var fragment = videoUri.Fragment; // timing fragments
            timings = fragment.Length > 0 ? fragment.Substring(3) : string.Empty; // strip off timing prefix ('#t=')
            // The next line will strip off the query too (if there is one).
            // Currently we never want the query here, if we do someday, we should use 'videoUri.PathAndQuery'.
            return videoUri.LocalPath.Substring(1); // most callers won't want the initial slash '/', LocalPath ensures no encoding
        }

        DateTime GetRealLastModifiedTime(FileInfo info)
        {
            if (info.LastWriteTime > info.CreationTime)
                return info.LastWriteTime;
            else
                return info.CreationTime;
        }

        public static string GetNewVideoFileName(string extension = ".mp4")
        {
            return Guid.NewGuid().ToString() + extension;
        }

        public DateTime DeactivateTime { get; set; }

        /// <summary>
        /// In case the user has been editing video files outside of Bloom, for example,
        /// after using the Show In Folder command in the sign language toolbox,
        /// we want to update the pages that show those videos to use the new versions.
        /// Unfortunately something, probably the browser itself, seems to be very
        /// persistent about caching videos, even though our server tells it not to cache
        /// things in the book folder (and debug builds don't ever tell it to cache anything).
        /// We prevent cache hits on modified files by adding a fake param to the URI.
        /// (Also we will remove any trimming...see comment below.)
        /// This function is called whenever Bloom is activated in Edit mode.
        /// </summary>
        /// <param name="sender"></param>
        /// <param name="eventArgs"></param>
        public void CheckForChangedVideoOnActivate(object sender, EventArgs eventArgs)
        {
            // We're only going to check for video changes on the current book, if any.
            // It's not inconceivable that whatever caches videos will keep a cached one
            // for another book, but I think trying to modify books we don't even have open
            // is to dangerous, as well as quite difficult.
            if (CurrentBook == null)
                return;

            // On Linux, this method interferes with successfully referencing a newly imported video file.
            // See https://issues.bloomlibrary.org/youtrack/issue/BL-6723.  Ignoring just the one call to
            // this method suffices for things  to work.  (On Windows, the sequence of events differs, but
            // this change is safe.)
            if (_importedVideoIntoBloom)
            {
                _importedVideoIntoBloom = false;
                return;
            }
            var videoFolderPath = BookStorage.GetVideoDirectoryAndEnsureExistence(
                CurrentBook.FolderPath
            );
            var filesModifiedSinceDeactivate = new DirectoryInfo(videoFolderPath)
                .GetFiles("*.mp4")
                .Where(f => GetRealLastModifiedTime(f) > DeactivateTime)
                .Select(f => f.FullName)
                .ToList();
            var moreFilesModified = new DirectoryInfo(videoFolderPath)
                .GetFiles("*.webm")
                .Where(f => GetRealLastModifiedTime(f) > DeactivateTime)
                .Select(f => f.FullName)
                .ToList();
            filesModifiedSinceDeactivate.AddRange(moreFilesModified);

            if (!filesModifiedSinceDeactivate.Any())
                return;

            // We might modify the current page, but the user may also have modified it
            // without doing anything to cause a Save before the deactivate. So save their
            // changes before we go to work on it.
            Model.MergeCurrentPageThenSave(() =>
            {
                foreach (var videoPath in filesModifiedSinceDeactivate)
                {
                    // The encoded form of the real file name is what we search for, because
                    // that is what is in the src (BL-16669).
                    var expectedSrcAttr = UrlPathString.CreateFromUnencodedString(
                        BookStorage.GetVideoFolderName + Path.GetFileName(videoPath)
                    );
                    var videoElts = CurrentBook.RawDom.SafeSelectNodes(
                        $"//video/source[contains(@src,'{expectedSrcAttr.UrlEncodedForHttpPath}')]"
                    );
                    if (videoElts.Length == 0)
                        continue; // not used in book, ignore

                    // OK, the user has modified the file outside of Bloom. Something is determined to cache video.
                    // Defeat it by setting a fake param.
                    // Note that doing this will discard any fragment in the existing URL, typically trimming.
                    // I think this is good...if the user has edited the video, we should start over assuming he
                    // wants all of it.

                    var newSrcAttr = UrlPathString.CreateFromUnencodedString(
                        BookStorage.GetVideoFolderName + Path.GetFileName(videoPath)
                    );
                    HtmlDom.SetSrcOfVideoElement(
                        newSrcAttr,
                        (SafeXmlElement)videoElts[0],
                        true,
                        "?now=" + DateTime.Now.Ticks
                    );
                }

                // Likewise, this is probably overkill, but it's a probably-rare case.
                View.UpdateAllThumbnails();
                return _pageSelection.CurrentSelection.Id;
            });
        }

        /// <summary>
        /// The state of one publishing pass over a book's videos. Converting or trimming a video replaces its
        /// file, but other containers in the same pass may still show the original (for example the
        /// bloomDataDiv copy of a custom cover's video container, or another page showing the same video with
        /// different timings). So replaced files are only deleted by Finish, once every container is done, and
        /// each original video is converted only once.
        /// </summary>
        public class VideoPublishingPass
        {
            /// <summary>Each original video's path, and the path of the playable video made from it
            /// (the same path when it needed no conversion).</summary>
            public readonly Dictionary<string, string> PlayableVideos =
                new Dictionary<string, string>();

            /// <summary>Each trim made so far (the playable video's path and the timings), and the trimmed
            /// file, so containers asking for the same trim share one file.</summary>
            public readonly Dictionary<string, string> TrimmedVideos =
                new Dictionary<string, string>();

            /// <summary>Files that a converted or trimmed video has replaced.</summary>
            public readonly HashSet<string> ReplacedFiles = new HashSet<string>();

            /// <summary>
            /// Deletes each replaced file that no container uses any more (<paramref name="filesInUse"/>
            /// holds the path each container now shows).
            /// </summary>
            public void Finish(ICollection<string> filesInUse)
            {
                foreach (var file in ReplacedFiles)
                {
                    if (!filesInUse.Contains(file))
                        RobustFile.Delete(file);
                }
            }
        }

        /// <summary>
        /// When publishing videos in any form but PDF, we want to trim the actual video to just the part that
        /// the user wants to see and add the controls attribute, so that the video controls are visible.
        /// A video in a codec that Chromium-based readers can't play is also converted to H.264 (BL-17114).
        /// </summary>
        /// <param name="videoContainerElement">bloom-videoContainer element from copied DOM</param>
        /// <param name="sourceBookFolder">This is assumed to be a staging folder, we may replace videos here!</param>
        /// <param name="pass">When several containers are processed together (see ProcessVideos), the pass they
        /// share, which defers deleting replaced files until all are done. Without one, the files this
        /// container's video replaced are deleted before returning.</param>
        /// <returns>the new filepath if a video file exists and was copied, empty string if no video file was found</returns>
        public static string PrepareVideoForPublishing(
            SafeXmlElement videoContainerElement,
            string sourceBookFolder,
            bool videoControls,
            VideoPublishingPass pass = null
        )
        {
            var videoFolder = Path.Combine(sourceBookFolder, "video");

            var videoElement = videoContainerElement.SelectSingleNode("video") as SafeXmlElement;
            if (videoElement == null)
                return string.Empty;

            // In each valid video element, we remove any timings in the 'src' attribute of the source element.
            var sourceElement = videoElement.SelectSingleNode("source") as SafeXmlElement;
            var srcAttrVal = sourceElement?.GetAttribute("src");
            if (string.IsNullOrEmpty(srcAttrVal))
                return string.Empty;

            string timings;
            var videoUrl = StripTimingFromVideoUrl(srcAttrVal, out timings);

            // Check for valid video file to match url
            var urlWithoutPrefix = UrlPathString.CreateFromUrlEncodedString(videoUrl.Substring(6)); // grab everything after 'video/'
            var originalVideoFilePath = Path.Combine(videoFolder, urlWithoutPrefix.NotEncoded); // any query already removed
            if (!RobustFile.Exists(originalVideoFilePath))
                return string.Empty;

            var ownPass = pass == null;
            if (ownPass)
                pass = new VideoPublishingPass();
            var haveFfmpeg = !string.IsNullOrEmpty(FfmpegProgram);
            var shouldTrim =
                haveFfmpeg
                && !string.IsNullOrEmpty(timings)
                && IsVideoMarkedForTrimming(sourceBookFolder, videoUrl, timings);

            // A book imported before Bloom converted unplayable videos on import (BL-17114), or uploaded
            // by an older Bloom, can still hold HEVC or other videos that Chromium-based readers can't
            // play. Convert them here, so the harvester's BloomPUB (and its Read Online copy) and ePUB
            // play too.
            var playablePath = originalVideoFilePath;
            if (
                haveFfmpeg
                && !pass.PlayableVideos.TryGetValue(originalVideoFilePath, out playablePath)
            )
            {
                playablePath = ConvertVideoToPlayableCodecIfNeeded(originalVideoFilePath);
                pass.PlayableVideos[originalVideoFilePath] = playablePath;
                if (playablePath != originalVideoFilePath)
                    pass.ReplacedFiles.Add(originalVideoFilePath);
            }

            var tempName = playablePath;
            if (shouldTrim)
            {
                var trimKey = playablePath + "#t=" + timings;
                var alreadyTrimmed = pass.TrimmedVideos.TryGetValue(trimKey, out tempName);
                if (!alreadyTrimmed)
                    tempName = Path.Combine(videoFolder, GetNewVideoFileName());
                var successful =
                    alreadyTrimmed || TrimVideoUsingFfmpeg(playablePath, tempName, timings);
                if (successful)
                {
                    pass.TrimmedVideos[trimKey] = tempName;
                    pass.ReplacedFiles.Add(playablePath);
                    var trimmedFileName =
                        BookStorage.GetVideoFolderName + Path.GetFileName(tempName);
                    HtmlDom.SetVideoElementUrl(
                        videoContainerElement,
                        UrlPathString.CreateFromUnencodedString(trimmedFileName),
                        false
                    );
                }
                else
                {
                    // probably doesn't exist, but if it does we don't need it.
                    // RobustFile.Delete does not throw if the file doesn't exist.
                    RobustFile.Delete(tempName);
                    tempName = playablePath;
                }
            }
            if (tempName == playablePath && playablePath != originalVideoFilePath)
            {
                // Converted but not trimmed: point at the converted video, keeping any timings
                // (which SetVideoElementUrl drops).
                HtmlDom.SetVideoElementUrl(
                    videoContainerElement,
                    UrlPathString.CreateFromUnencodedString(
                        BookStorage.GetVideoFolderName + Path.GetFileName(playablePath)
                    ),
                    false
                );
                if (!string.IsNullOrEmpty(timings))
                    sourceElement.SetAttribute(
                        "src",
                        sourceElement.GetAttribute("src") + "#t=" + timings
                    );
            }

            if (ownPass)
                pass.Finish(new HashSet<string> { tempName });

            if (videoControls)
            {
                // Add playback controls needed for videos to work in Readium and possibly other epub readers.
                videoElement.SetAttribute("controls", string.Empty);
            }

            return tempName;
        }

        /// <summary>
        /// While publishing, makes an H.264 copy of the video at <paramref name="videoFilePath"/> if it is in a
        /// codec that Chromium-based readers can't play (see PlanVideoReencode). Returns the path of the video to
        /// publish: the new copy, or <paramref name="videoFilePath"/> when no conversion was needed or it failed.
        /// The original is left for the caller to delete.
        /// </summary>
        internal static string ConvertVideoToPlayableCodecIfNeeded(string videoFilePath)
        {
            var ffmpegOutput = GetVideoCharacteristicsOutput(videoFilePath);
            if (string.IsNullOrWhiteSpace(ffmpegOutput))
                return videoFilePath;
            var convertedPath = Path.Combine(
                Path.GetDirectoryName(videoFilePath),
                GetNewVideoFileName()
            );
            // Publishing leaves a video's sound alone; only importing removes it for sign language.
            var plan = PlanVideoReencode(
                ffmpegOutput,
                videoFilePath,
                convertedPath,
                hasSignLanguage: false
            );
            if (plan == null || !plan.MustChangeCodec)
                return videoFilePath;
            var result = CommandLineRunner.Run(
                FfmpegProgram,
                plan.Parameters,
                "",
                (int)plan.Duration.TotalSeconds + 60,
                new NullProgress()
            );
            if (result.DidTimeOut || result.ExitCode != 0 || !RobustFile.Exists(convertedPath))
            {
                Logger.WriteEvent(
                    $"ConvertVideoToPlayableCodecIfNeeded: ffmpeg could not convert {videoFilePath}: timed out={result.DidTimeOut}; exit code={result.ExitCode}; stderr= {result.StandardError}"
                );
                RobustFile.Delete(convertedPath);
                return videoFilePath;
            }
            return convertedPath;
        }

        /// <summary>
        /// Loops through all the videoContainers and prepares them for publishing. This includes trimming.
        /// EpubMaker has different requirements and uses a slightly different process [in CopyVideos()],
        /// but BookCompressor.CompressDirectory() for BloomPUB and BloomS3Client.UploadBook() for Upload use this method.
        /// </summary>
        public static void ProcessVideos(
            IEnumerable<SafeXmlElement> videoContainerElements,
            string sourceFolder
        )
        {
            if (videoContainerElements == null) // probably a test
                return;
            // We are counting on this method processing the videos before
            // the recursive CompressDirectory() method gets to the video subdirectory.
            // We are also assuming that 'sourceFolder' is a staging folder (so we can delete modified videos).
            var pass = new VideoPublishingPass();
            var filesInUse = new HashSet<string>();
            foreach (var videoContainerElement in videoContainerElements)
            {
                var path = PrepareVideoForPublishing(
                    videoContainerElement,
                    sourceFolder,
                    videoControls: false,
                    pass
                );
                if (!string.IsNullOrEmpty(path))
                    filesInUse.Add(path);
            }
            pass.Finish(filesInUse);
        }

        private static bool IsVideoMarkedForTrimming(
            string sourceBookFolder,
            string videoUrl,
            string rawTimings
        )
        {
            var timings = new[] { 0.0m, 0.0m };
            ConvertRawTimingsToDecimalArray(rawTimings, timings);
            var startTrimPoint = timings[0];
            var endTrimPoint = timings[1];
            if (startTrimPoint > 0)
                return true;

            var stats = new Dictionary<string, object>();
            var videoFilePath = Path.Combine(sourceBookFolder, videoUrl);
            var output = RunFfmpegOnVideoToGetStatistics(null, videoFilePath);
            ParseDuration(output, stats);
            var durStr = stats["duration"] as string;
            var duration = ConvertHhMmSsStringToSeconds(durStr);
            // if our trim setting is less than 1/10 second from the end of the whole video, don't bother trimming the video.
            // duration in seconds is equal to the endpoint of the (untrimmed) video.
            return duration - endTrimPoint > 0.1m;
        }

        /// <summary>
        /// Writes the stretch of the video at <paramref name="sourceVideoFilePath"/> that
        /// <paramref name="timings"/> ("start,end" in seconds) names to <paramref name="destinationPath"/>.
        /// Returns false, leaving the caller to publish the whole video, when ffmpeg fails or writes a
        /// video that has no picture or cannot be read.
        /// </summary>
        private static bool TrimVideoUsingFfmpeg(
            string sourceVideoFilePath,
            string destinationPath,
            string timings
        )
        {
            Guard.Against(
                string.IsNullOrEmpty(FfmpegProgram),
                "Caller should have verified 'ffmpeg' existence."
            );
            var timingArray = timings.Split(',');
            var endSeconds = double.Parse(timingArray[1], CultureInfo.InvariantCulture);
            var startTiming = ConvertSecondsToHhMmSsString(timingArray[0]);
            var endTiming = ConvertSecondsToHhMmSsString(timingArray[1]);
            // Run ffmpeg on the file to trim it down using the timings.
            // -hide_banner = don't write all the version and build information to the console
            // -y = always overwrite output file
            // -i <path> = specify input file
            // -ss HH:MM:SS.T = trim to this start time. After -i, so that ffmpeg decodes from the start of the
            //   video and cuts the copied audio at the same time as the video. (Before -i, the copied audio
            //   would start at the keyframe before the trim, out of step with the re-encoded video.)
            // -to HH:MM:SS.T = trim to this end time
            // H264EncodeOptions = re-encode the video, as importing a video does. Copying the video stream
            //   instead can only cut on a keyframe: a trim with no keyframe inside it would come out with no
            //   picture at all, and one with sparse keyframes would lose its start.
            // -vf "scale=..." = keep both dimensions even, which the H.264 encoder requires
            // -c:a copy = copy the audio stream (if any) with no codec modification
            var parameters =
                $"-hide_banner -y -i \"{sourceVideoFilePath}\" -ss {startTiming} -to {endTiming} {H264EncodeOptions} -vf \"scale=trunc(iw/2)*2:trunc(ih/2)*2\" -c:a copy \"{destinationPath}\"";
            var result = CommandLineRunner.Run(
                FfmpegProgram,
                parameters,
                "",
                (int)endSeconds + 60, // ffmpeg decodes from the beginning of the video
                new NullProgress()
            );
            if (result.DidTimeOut)
            {
                Logger.WriteEvent(
                    $"ffmpeg timed out trimming {sourceVideoFilePath} for publication"
                );
                return false;
            }

            if (result.ExitCode != 0 || !RobustFile.Exists(destinationPath))
            {
                Logger.WriteEvent(
                    $"ffmpeg could not trim {sourceVideoFilePath} for publication: exit code={result.ExitCode}; stderr= {result.StandardError}"
                );
                return false;
            }

            var trimmedDescription = GetVideoCharacteristicsOutput(destinationPath);
            if (
                !Regex.IsMatch(trimmedDescription, "Stream #.*: Video: ")
                || GetVideoDuration(trimmedDescription) == TimeSpan.Zero
            )
            {
                Logger.WriteEvent(
                    $"ffmpeg trimmed {sourceVideoFilePath} (timings {timings}) to a video with no picture: {trimmedDescription}"
                );
                return false;
            }

            return true;
        }

        private static string ConvertSecondsToHhMmSsString(string seconds)
        {
            var time = TimeSpan.FromSeconds(double.Parse(seconds, CultureInfo.InvariantCulture));
            return time.ToString(@"hh\:mm\:ss\.f");
        }

        private static decimal ConvertHhMmSsStringToSeconds(string hhmmss)
        {
            var formatString = hhmmss.Length > 7 ? "HH:mm:ss.f" : "mm:ss.f";
            var dt = DateTime.ParseExact(hhmmss, formatString, CultureInfo.InvariantCulture);
            return dt.Hour * 3600m + dt.Minute * 60m + dt.Second + dt.Millisecond / 1000m;
        }
    }
}
