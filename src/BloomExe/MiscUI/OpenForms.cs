using System;
using System.Collections.Generic;
using System.Windows.Forms;

namespace Bloom.MiscUI
{
    /// <summary>
    /// Reads Application.OpenForms from a thread other than the UI thread.
    /// </summary>
    public static class OpenForms
    {
        /// <summary>
        /// A copy of Application.OpenForms. It reads the collection through its indexer, which takes
        /// the lock that the UI thread takes to add or remove a form, because enumerating the
        /// collection while a form opens or closes throws "Collection was modified". A form that
        /// opens or closes during the copy may be left out of it or copied twice.
        /// </summary>
        public static List<Form> Snapshot()
        {
            var openForms = Application.OpenForms;
            var forms = new List<Form>();
            for (var i = 0; i < openForms.Count; i++)
            {
                try
                {
                    forms.Add(openForms[i]);
                }
                catch (ArgumentOutOfRangeException)
                {
                    // A form closed after we read Count; the ones that are left are copied.
                    break;
                }
            }
            return forms;
        }
    }
}
