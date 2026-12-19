import { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatOneDReader, RGBLuminanceSource } from '@zxing/library';

/** Loaded only if the browser lacks a native EAN/ITF reader. Camera frames remain on the device. */
export function createCartonReader(): (frame: ImageData) => string | null {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.ITF]);
  hints.set(DecodeHintType.ALLOWED_LENGTHS, [14]);
  const reader = new MultiFormatOneDReader(hints);
  return ({ width, height, data }) => {
    const luminance = new Uint8ClampedArray(width * height);
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      luminance[j] = (data[i] + 2 * data[i + 1] + data[i + 2]) >>> 2;
    }
    try {
      const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance, width, height)));
      return reader.decode(bitmap, hints).getText();
    } catch { return null; }
  };
}
