/**
 * Shared label / input / count metrics for New request active screens.
 * Responsive across compact (<360), standard mobile, and tablet viewports,
 * matching HotelReserveScreen input clarity (48px height, 16px readable text).
 */
export function requestFormFieldChrome(width: number) {
  if (width < 360) {
    return {
      labelSize: 11,
      labelLetter: 1.0,
      labelMarginBottom: 6,
      helperSize: 12,
      helperLineHeight: 16,
      helperMarginTop: 5,
      inputHeight: 46,
      inputSize: 15,
      inputLineHeight: 20,
      inputPadH: 13,
      inputPadV: 11,
      inputRadius: 12,
      scheduleMinHeight: 54,
      textareaMinHeight: 104,
      countButton: 32,
      countIcon: 15,
      countValueSize: 14,
      countValueMinWidth: 20,
      countGap: 6,
      countPad: 3,
      ageChip: 36,
      iconSize: 18,
    };
  }
  if (width < 768) {
    return {
      labelSize: 11,
      labelLetter: 1.1,
      labelMarginBottom: 6,
      helperSize: 12,
      helperLineHeight: 17,
      helperMarginTop: 6,
      inputHeight: 48,
      inputSize: 16,
      inputLineHeight: 21,
      inputPadH: 14,
      inputPadV: 12,
      inputRadius: 12,
      scheduleMinHeight: 58,
      textareaMinHeight: 116,
      countButton: 34,
      countIcon: 16,
      countValueSize: 14,
      countValueMinWidth: 22,
      countGap: 6,
      countPad: 3,
      ageChip: 38,
      iconSize: 18,
    };
  }
  return {
    labelSize: 12,
    labelLetter: 1.2,
    labelMarginBottom: 8,
    helperSize: 13,
    helperLineHeight: 18,
    helperMarginTop: 6,
    inputHeight: 50,
    inputSize: 16,
    inputLineHeight: 22,
    inputPadH: 16,
    inputPadV: 12,
    inputRadius: 12,
    scheduleMinHeight: 60,
    textareaMinHeight: 124,
    countButton: 36,
    countIcon: 17,
    countValueSize: 15,
    countValueMinWidth: 24,
    countGap: 8,
    countPad: 4,
    ageChip: 40,
    iconSize: 20,
  };
}
