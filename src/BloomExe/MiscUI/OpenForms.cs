using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;

namespace Bloom.MiscUI
{
    /// <summary>
    /// Reads Application.OpenForms from a thread other than the UI thread.
    /// </summary>
    public static class OpenForms
    {
        /// <summary>
        /// The lock that WinForms takes whenever it adds a form to Application.OpenForms or
        /// removes one. It is internal to WinForms, so we find it by reflection.
        /// </summary>
        private static readonly object s_formsLock = typeof(FormCollection)
            .GetField("CollectionSyncRoot", BindingFlags.NonPublic | BindingFlags.Static)
            ?.GetValue(null);

        /// <summary>
        /// Whether this WinForms has the lock that Snapshot copies under.
        /// </summary>
        internal static bool HasFormsLock => s_formsLock != null;

        /// <summary>
        /// A copy of Application.OpenForms, in the order the forms opened. Enumerating the
        /// collection while the UI thread opens or closes a form throws "Collection was
        /// modified", so this copies it while holding the lock that WinForms takes to add or
        /// remove a form.
        /// </summary>
        public static List<Form> Snapshot()
        {
            if (s_formsLock != null)
            {
                lock (s_formsLock)
                    return Application.OpenForms.Cast<Form>().ToList();
            }
            // A WinForms without that lock: read the collection by index, which WinForms
            // locks for each read. A form that closes during the copy can make it skip another.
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
                    break;
                }
            }
            return forms;
        }
    }
}
