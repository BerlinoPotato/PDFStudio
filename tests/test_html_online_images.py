import os
from pathlib import Path
import subprocess

import pytest


ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.skipif(os.name != "nt", reason="Windows native broker")
def test_online_broker_boundaries(tmp_path):
    source = ROOT / "native/HtmlOnlineImages.cs"
    assert source.exists(), "native online image broker is missing"
    harness = tmp_path / "OnlineCheck.cs"
    harness.write_text(r"""
using System;
using System.Net;
using System.Text;
class OnlineCheck {
    static void Check(bool value, string message) { if (!value) throw new Exception(message); }
    static void Main() {
        var image = new Uri("https://tkanibotique.ru/_sh/87/8778.jpg");
        var search = new Uri("https://api.openverse.org/v1/images/?q=satin&page_size=10&mature=false");
        var commons = new Uri("https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=satin+filetype%3Abitmap&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime&iiurlwidth=640&format=json&origin=*");
        using (var broker = new HtmlOnlineImages()) {
            Check(!broker.Enabled && !broker.Allows(image,false), "offline default");
            broker.Enable(new[]{"tkanibotique.ru","api.openverse.org","commons.wikimedia.org"});
            Check(broker.Allows(image,false) && broker.Allows(search,true) && broker.Allows(commons,true), "approved");
            Check(!broker.Allows(new Uri("https://unapproved.example/p.jpg"), false), "unapproved");
            foreach(var u in new[]{"http://tkanibotique.ru/p","https://u@tkanibotique.ru/p","https://tkanibotique.ru:444/p","https://localhost/p","https://127.0.0.1/p","https://host.local/p"})
                Check(!HtmlOnlineImages.IsSupported(new Uri(u),false), u);
            foreach(var u in new[]{search+"&callback=x", search+"&q=second", commons+"&action=edit", "https://api.openverse.org/v1/auth_tokens/"})
                Check(!HtmlOnlineImages.IsSupported(new Uri(u),true),u);
            Check(!broker.Allows(search,false) && !broker.Allows(image,true),"separate resource classes");
            broker.Disable();
            Check(!broker.Allows(image,false),"off");
            broker.Enable(new[]{"api.openverse.org"});
            Check(!broker.Allows(image,false),"replace grants");
        }
        foreach(var s in new[]{"127.0.0.1","10.2.3.4","169.254.169.254","192.168.1.1","100.64.0.1","198.18.0.1","172.31.1.1","224.1.1.1","255.255.255.255","::1","::ffff:127.0.0.1"})
            Check(!HtmlOnlineImages.IsPublicAddress(IPAddress.Parse(s)),s);
        Check(HtmlOnlineImages.IsPublicAddress(IPAddress.Parse("185.15.58.224")),"public address");
        Check(!HtmlOnlineImages.ValidBody("image/jpeg",Encoding.UTF8.GetBytes("<html/>"),false),"html blocked");
        Check(HtmlOnlineImages.ValidBody("image/png",new byte[]{137,80,78,71,13,10,26,10},false),"PNG signature");
        Check(!HtmlOnlineImages.ValidBody("image/svg+xml",Encoding.UTF8.GetBytes("<svg/>"),false),"active image blocked");
        Check(HtmlOnlineImages.ValidBody("application/json",Encoding.UTF8.GetBytes("{\"results\":[]}"),true),"json");
        Check(!HtmlOnlineImages.ValidBody("application/json",Encoding.UTF8.GetBytes("<script/>"),true),"search MIME spoof");
    }
}
""", encoding="utf-8")
    exe = tmp_path / "OnlineCheck.exe"
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(compiler), "/nologo", "/r:System.Web.Extensions.dll", "/out:" + str(exe),
                    str(source), str(harness)], check=True)
    subprocess.run([str(exe)], check=True)
