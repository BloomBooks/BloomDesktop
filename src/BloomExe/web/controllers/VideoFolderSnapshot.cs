using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.Book;

namespace Bloom.web.controllers
{
    /// <summary>
    /// The video files in one book's video folder at one moment, each with its times and size,
    /// so that a later look can tell which of those files changed since. A file that was not
    /// there at that moment is not one that changed: Bloom gives every video that it adds to
    /// a book (recorded, imported or pasted) a name that is new to the folder.
    /// </summary>
    public class VideoFolderSnapshot
    {
        private static readonly HashSet<string> VideoExtensions = new HashSet<string>(
            StringComparer.OrdinalIgnoreCase
        )
        {
            ".mp4",
            ".webm",
        };

        private readonly record struct VideoFileState(
            DateTime Created,
            DateTime Written,
            long Length
        );

        private readonly Dictionary<string, VideoFileState> _files;

        private VideoFolderSnapshot(string bookFolderPath, Dictionary<string, VideoFileState> files)
        {
            BookFolderPath = bookFolderPath;
            _files = files;
        }

        /// <summary>The folder of the book whose videos this records.</summary>
        public string BookFolderPath { get; }

        /// <summary>
        /// Records the videos in the video folder of the book at <paramref name="bookFolderPath"/>
        /// as they are now (none when the book has no video folder).
        /// </summary>
        public static VideoFolderSnapshot Take(string bookFolderPath)
        {
            return new VideoFolderSnapshot(bookFolderPath, ReadVideos(bookFolderPath));
        }

        /// <summary>
        /// The full paths of the recorded videos that are still in the folder and whose times
        /// or size now differ from what was recorded.
        /// </summary>
        public List<string> ChangedFiles()
        {
            return ReadVideos(BookFolderPath)
                .Where(file =>
                    _files.TryGetValue(file.Key, out var recorded) && recorded != file.Value
                )
                .Select(file => file.Key)
                .ToList();
        }

        private static Dictionary<string, VideoFileState> ReadVideos(string bookFolderPath)
        {
            var videos = new Dictionary<string, VideoFileState>(StringComparer.OrdinalIgnoreCase);
            var folder = new DirectoryInfo(BookStorage.GetVideoFolderPath(bookFolderPath));
            if (!folder.Exists)
                return videos;
            foreach (var file in folder.EnumerateFiles())
            {
                if (VideoExtensions.Contains(file.Extension))
                    videos[file.FullName] = new VideoFileState(
                        file.CreationTimeUtc,
                        file.LastWriteTimeUtc,
                        file.Length
                    );
            }
            return videos;
        }
    }
}
