"""Local raster decoding shared by document imports and editor assets."""
import io
from PIL import Image, ImageOps, UnidentifiedImageError

IMAGE_EXTENSIONS = {'.png', '.apng', '.jpg', '.jpeg', '.jpe', '.jfif', '.webp',
                    '.avif', '.avifs', '.gif', '.bmp', '.dib', '.tif', '.tiff',
                    '.ico', '.icns', '.jp2', '.j2k', '.jpc', '.jpf', '.jpx',
                    '.j2c', '.tga', '.pcx', '.ppm', '.pgm', '.pbm', '.pnm',
                    '.qoi', '.dds', '.psd'}
IMAGE_FORMATS = ('PNG', 'JPEG', 'WEBP', 'AVIF', 'GIF', 'BMP', 'DIB',
                 'TIFF', 'ICO', 'ICNS', 'JPEG2000', 'TGA', 'PCX', 'PPM',
                 'QOI', 'DDS', 'PSD')
MAX_PIXELS = 50_000_000


def decode_images(data: bytes, *, all_tiff_pages=False):
    """Return display-ready PNG frames and notices without changing source bytes."""
    try:
        with Image.open(io.BytesIO(data), formats=IMAGE_FORMATS) as image:
            count = getattr(image, 'n_frames', 1)
            pages = count if all_tiff_pages and image.format == 'TIFF' else 1
            if pages > 1000:
                raise ValueError('Use a TIFF with no more than 1,000 pages.')
            notices = []
            if count > 1 and pages == 1:
                notices.append('Only the first frame/page is used for this image.')
            frames, pixels = [], 0
            for index in range(pages):
                image.seek(index)
                pixels += image.width * image.height
                if pixels > MAX_PIXELS:
                    raise ValueError('Use an image below 50 megapixels in total across its pages.')
                # Decode now so damaged/truncated files fail before adding a document.
                image.load()
                orientation = image.getexif().get(274, 1)
                if image.format == 'PNG' and count == 1 and orientation == 1:
                    frames.append(data)  # Preserve exact PNG bytes and transparency.
                    continue
                frame = ImageOps.exif_transpose(image)
                mode = 'RGBA' if 'A' in frame.getbands() or 'transparency' in frame.info else 'RGB'
                output = io.BytesIO()
                frame.convert(mode).save(output, format='PNG', dpi=image.info.get('dpi', (96, 96)))
                frames.append(output.getvalue())
            return frames, notices
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise ValueError('This image is damaged or uses an unsupported image encoding.') from error
