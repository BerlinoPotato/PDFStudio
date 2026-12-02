// Read only the image bytes supplied by the user's paste gesture.
export function clipboardImages(data: DataTransfer): File[] {
 const files = Array.from(data.files).filter(file => file.type.startsWith('image/'));
 const images = files.length ? files : Array.from(data.items)
  .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
  .map(item => item.getAsFile()).filter((file): file is File => file !== null);
 return images.map((file, index) => {
  const extension = ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/bmp':'bmp','image/tiff':'tiff'} as Record<string,string>)[file.type];
  return extension ? new File([file], `Clipboard-${Date.now()}-${index+1}.${extension}`, {type:file.type}) : file;
 });
}
