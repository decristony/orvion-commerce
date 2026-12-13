"""
Gera os ZIPs de teste de imagens (válido, zip-slip, link simbólico, arquivo gigante).
Uso: python make-image-fixtures.py   (requer Pillow)
"""
import io
import zipfile
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent


def img(fmt: str, color: str, size=(400, 400)) -> bytes:
    b = io.BytesIO()
    Image.new("RGB", size, color).save(b, fmt)
    return b.getvalue()


jpg = img("JPEG", "red")
png = img("PNG", "blue")
webp = img("WEBP", "green")
(HERE / "foto.jpg").write_bytes(jpg)
(HERE / "foto.png").write_bytes(png)
(HERE / "foto.webp").write_bytes(webp)
(HERE / "foto.gif").write_bytes(img("GIF", "yellow", (50, 30)))

with zipfile.ZipFile(HERE / "imagens.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("IMG-A.jpg", jpg)  # principal do SKU IMG-A
    z.writestr("IMG-A-2.png", png)  # 2ª imagem do SKU IMG-A
    z.writestr("fotos/produto-b (1).webp", webp)  # pelo handle, dentro de pasta
    z.writestr("capa-c.jpg", img("JPEG", "white"))  # referenciada pela coluna Imagens
    z.writestr("copia.jpg", jpg)  # conteúdo repetido (reaproveita o mesmo arquivo)
    z.writestr("sem-dono.png", img("PNG", "black"))  # não associada a nenhum produto
    z.writestr("falso.jpg", b"isto nao e uma imagem, e texto")  # extensão mente
    z.writestr("vetor.svg", b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    z.writestr("__MACOSX/._IMG-A.jpg", b"lixo do mac")  # ignorado
    z.writestr("leia-me.txt", b"texto")

with zipfile.ZipFile(HERE / "slip.zip", "w") as z:
    z.writestr("ok.png", png)
    z.writestr(zipfile.ZipInfo("../../fora.png"), png)

with zipfile.ZipFile(HERE / "symlink.zip", "w") as z:
    info = zipfile.ZipInfo("link.png")
    info.external_attr = (0o120777 << 16)
    info.create_system = 3
    z.writestr(info, "/etc/passwd")
    z.writestr("ok.png", png)

with zipfile.ZipFile(HERE / "gigante.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("gigante.png", b"\x89PNG\r\n\x1a\n" + b"\x00" * (12 * 1024 * 1024))
    z.writestr("ok.png", png)

print("ok")
