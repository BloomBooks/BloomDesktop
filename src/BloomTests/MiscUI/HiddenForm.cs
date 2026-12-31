using System.Drawing;
using System.Windows.Forms;

namespace BloomTests.MiscUI
{
    /// <summary>
    /// A form that opens off every screen, without taking the keyboard from whoever is at
    /// this machine.
    /// </summary>
    internal class HiddenForm : Form
    {
        public HiddenForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-32000, -32000);
            Size = new Size(1, 1);
        }

        protected override bool ShowWithoutActivation => true;
    }
}
