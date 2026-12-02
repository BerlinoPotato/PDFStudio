"""Compile the native WebView2 window host using the existing Windows SDK files."""
import argparse
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pdfstudio import __version__
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output-dir', type=Path, default=ROOT / 'vendor/native-host',
                    help='Build into a separate directory when another host is in use.')
output = parser.parse_args().output_dir.resolve()
output.mkdir(parents=True, exist_ok=True)
webview = importlib.util.find_spec('webview')
library = (Path(webview.origin).parent / 'lib' if webview else
           ROOT / 'build/desktop-venv/Lib/site-packages/webview/lib')
compiler = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
references = ['System.Windows.Forms.dll', 'System.Drawing.dll', 'System.Web.dll', 'System.Web.Extensions.dll',
              str(library / 'Microsoft.Web.WebView2.Core.dll'), str(library / 'Microsoft.Web.WebView2.WinForms.dll')]
metadata = ROOT / 'build/native-version.cs'
metadata.parent.mkdir(parents=True, exist_ok=True)
metadata.write_text('using System.Reflection;\n' + '\n'.join(
    f'[assembly: {name}("{value}")]' for name, value in {
        'AssemblyTitle': 'PDF Studio', 'AssemblyProduct': 'PDF Studio',
        'AssemblyVersion': '.'.join(str(int(n)) for n in __version__.split('.')) + '.0',
        'AssemblyFileVersion': __version__ + '.0', 'AssemblyInformationalVersion': __version__,
    }.items()), encoding='utf-8')
model = ROOT / 'build/HtmlEditModel.js'
subprocess.run(['node', str(ROOT / 'web/build-html-editor.mjs'), str(model)], check=True)
sources = ['WindowHost.cs', 'HtmlWorkspace.cs', 'HtmlViewer.cs', 'HtmlResources.cs', 'HtmlWorkingCopy.cs', 'HtmlProjectEditor.cs']
for name, target in [('PDFStudioHost.exe', 'exe'), ('PDFStudio.exe', 'winexe')]:
    subprocess.run([str(compiler), '/nologo', '/optimize+', '/target:' + target, '/platform:x64',
                    '/win32icon:' + str(ROOT / 'web/dist/branding/pdfstudio.ico'),
                    '/out:' + str(output / name), *['/reference:' + item for item in references],
                    '/resource:' + str(ROOT / 'native/HtmlEditSurface.html') + ',HtmlEditSurface.html',
                    '/resource:' + str(model) + ',HtmlEditModel.js',
                    str(metadata), *[str(ROOT / 'native' / source) for source in sources]], check=True)
for name in ('Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll'):
    shutil.copy2(library / name, output / name)
shutil.copy2(library / 'runtimes/win-x64/native/WebView2Loader.dll', output / 'WebView2Loader.dll')
subprocess.run([str(compiler), '/nologo', '/optimize+', '/target:exe', '/platform:x64',
                '/reference:Microsoft.CSharp.dll', '/reference:System.Core.dll',
                '/out:' + str(output / 'PowerPointConverter.exe'), str(metadata),
                str(ROOT / 'native/PowerPointConverter.cs')], check=True)
print('Built native window host:', output / 'PDFStudioHost.exe')
