# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_all

datas = [('C:\\beeonedrive\\OneDrive - TAL Apparel\\B1DOnline\\05 B1DTools\\obt\\projects\\utils\\PDFStudio\\vendor\\native-host', 'vendor/native-host'), ('C:\\beeonedrive\\OneDrive - TAL Apparel\\B1DOnline\\05 B1DTools\\obt\\projects\\utils\\PDFStudio\\web\\dist', 'web/dist'), ('C:\\beeonedrive\\OneDrive - TAL Apparel\\B1DOnline\\05 B1DTools\\obt\\projects\\utils\\PDFStudio\\vendor\\licenses', 'vendor/licenses'), ('C:\\beeonedrive\\OneDrive - TAL Apparel\\B1DOnline\\05 B1DTools\\obt\\projects\\utils\\PDFStudio\\vendor\\prerequisites', 'vendor/prerequisites')]
binaries = []
hiddenimports = ['PIL._imaging', 'webview.platforms.winforms', 'webview.platforms.edgechromium', 'webview.platforms.win32']
tmp_ret = collect_all('pymupdf')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('webview')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('pythonnet')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('clr_loader')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('markdown')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]


a = Analysis(
    ['C:\\beeonedrive\\OneDrive - TAL Apparel\\B1DOnline\\05 B1DTools\\obt\\projects\\utils\\PDFStudio\\run.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['pandas', 'pytest', 'matplotlib', 'IPython'],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='PDFStudio',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    version='C:\\beeonedrive\\OneDrive - TAL Apparel\\B1DOnline\\05 B1DTools\\obt\\projects\\utils\\PDFStudio\\build\\windows-version-info.txt',
    icon=['C:\\beeonedrive\\OneDrive - TAL Apparel\\B1DOnline\\05 B1DTools\\obt\\projects\\utils\\PDFStudio\\web\\dist\\branding\\pdfstudio.ico'],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='PDFStudio',
)
