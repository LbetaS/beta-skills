import {
  createDefaultSettings,
  layoutArticle,
  resolveAuthorHeaderMetrics,
  resolveAuthorHeaderY,
  resolveImageSourceRect,
  shouldShowAuthorHeader,
  shouldShowTitleHeader,
  wrapParagraph,
} from './layout.js';

export function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function resolveLetterSpacing(style = {}) {
  const letterSpacing = Number(style.letterSpacing);
  return Number.isFinite(letterSpacing) ? letterSpacing : 0;
}

function measureTextWidth(context, text, style = {}) {
  const letterSpacing = resolveLetterSpacing(style);
  const textWidth = context.measureText(text).width;
  const gapCount = Math.max(0, Array.from(String(text)).length - 1);
  return textWidth + gapCount * letterSpacing;
}

function drawText(context, text, x, y, style = {}) {
  const letterSpacing = resolveLetterSpacing(style);
  if (!letterSpacing) {
    context.fillText(text, x, y);
    return;
  }

  let cursorX = x;
  for (const char of Array.from(String(text))) {
    context.fillText(char, cursorX, y);
    cursorX += context.measureText(char).width + letterSpacing;
  }
}

export function makeCanvasMeasurer(settings) {
  const canvas = makeCanvas(10, 10);
  const context = canvas.getContext('2d');
  return (text, style = {}) => {
    const size = style.fontSize ?? settings.fontSize;
    const weight = style.fontWeight ?? 400;
    const family = style.fontFamily ?? settings.fontFamily;
    context.fontKerning = 'normal';
    context.letterSpacing = '0px';
    context.font = `${weight} ${size}px ${family}`;
    return measureTextWidth(context, text, style);
  };
}

function measureWithContext(context, settings) {
  return (text, style = {}) => {
    const size = style.fontSize ?? settings.fontSize;
    const weight = style.fontWeight ?? 400;
    const family = style.fontFamily ?? settings.fontFamily;
    context.font = `${weight} ${size}px ${family}`;
    return measureTextWidth(context, text, style);
  };
}

function drawAuthorHeader(context, settings, avatarImage, avatarY) {
  const authorMetrics = resolveAuthorHeaderMetrics(settings);
  const avatarSize = authorMetrics.avatarSize;
  const avatarX = settings.marginLeft;
  const nameX = avatarX + avatarSize + Math.round(avatarSize * 0.22);
  const nameY = avatarY + Math.round(avatarSize * 0.06);
  const dateY = avatarY + Math.round(avatarSize * 0.45);

  context.textBaseline = 'top';
  context.save();
  context.beginPath();
  context.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
  context.clip();

  if (avatarImage) {
    const side = Math.min(avatarImage.naturalWidth || avatarImage.width, avatarImage.naturalHeight || avatarImage.height);
    const sx = ((avatarImage.naturalWidth || avatarImage.width) - side) / 2;
    const sy = ((avatarImage.naturalHeight || avatarImage.height) - side) / 2;
    context.drawImage(avatarImage, sx, sy, side, side, avatarX, avatarY, avatarSize, avatarSize);
  } else {
    context.fillStyle = settings.accentColor;
    context.fillRect(avatarX, avatarY, avatarSize, avatarSize);
    context.fillStyle = settings.backgroundColor;
    context.font = `700 ${Math.round(avatarSize * 0.45)}px ${settings.fontFamily}`;
    context.textAlign = 'center';
    context.fillText(Array.from(settings.authorName || '文')[0], avatarX + avatarSize / 2, avatarY + avatarSize * 0.28);
    context.textAlign = 'left';
  }
  context.restore();

  context.fillStyle = settings.textColor;
  context.font = `700 ${authorMetrics.authorNameFontSize}px ${settings.fontFamily}`;
  context.fillText(settings.authorName || '作者', nameX, nameY, settings.width - settings.marginRight - nameX);
  context.fillStyle = settings.footerTextColor;
  context.font = `${settings.fontWeight} ${authorMetrics.authorDateFontSize}px ${settings.fontFamily}`;
  context.fillText(settings.authorDate || '', nameX, dateY, settings.width - settings.marginRight - nameX);
}

function drawFirstPageHeader(context, settings, avatarImage) {
  const showTitle = shouldShowTitleHeader(settings);
  const showAuthor = shouldShowAuthorHeader(settings);
  context.textBaseline = 'top';

  if (!showTitle) {
    if (showAuthor) drawAuthorHeader(context, settings, avatarImage, resolveAuthorHeaderY(settings));
    return;
  }

  const title = String(settings.articleTitle || '').trim();
  if (!title) {
    drawAuthorHeader(context, settings, avatarImage, settings.marginTop);
    return;
  }

  const titleStyle = {
    fontSize: settings.titleFontSize,
    fontFamily: settings.fontFamily,
    fontWeight: settings.titleFontWeight,
    letterSpacing: settings.titleLetterSpacing,
  };
  const titleLines = wrapParagraph(title, settings, measureWithContext(context, settings), titleStyle);
  let y = settings.titleTop;

  context.fillStyle = settings.textColor;
  context.font = `${settings.titleFontWeight} ${settings.titleFontSize}px ${settings.fontFamily}`;
  for (const line of titleLines) {
    drawText(context, line, settings.marginLeft, y, titleStyle);
    y += settings.titleLineHeight;
  }

  y += settings.titleUnderlineGap;
  context.fillStyle = settings.accentColor;
  context.fillRect(settings.marginLeft, y, settings.titleUnderlineWidth, settings.titleUnderlineHeight);

  y += settings.titleUnderlineHeight;
  if (showAuthor) {
    drawAuthorHeader(context, settings, avatarImage, resolveAuthorHeaderY(settings, y));
  }
}

export function formatPageNumber(currentPage, totalPages) {
  return `${currentPage} / ${totalPages}`;
}

function drawPageNumber(context, page, settings, totalPages) {
  context.save();
  context.textAlign = 'right';
  context.textBaseline = 'top';
  context.fillStyle = settings.pageNumberColor;
  context.font = `700 30px ${settings.fontFamily}`;
  context.fillText(formatPageNumber(page.index + 1, totalPages), settings.width - settings.marginRight, settings.height - 132);
  context.restore();
}

function drawFooter(context, page, settings, totalPages) {
  if (!settings.footerEnabled) {
    drawPageNumber(context, page, settings, totalPages);
    return;
  }

  const lineY = settings.height - settings.footerHeight + 36;
  const textY = settings.height - 132;
  const footerTitle = String(settings.footerTitle || settings.articleTitle || '').trim();

  context.save();
  context.strokeStyle = settings.footerLineColor;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(settings.marginLeft, lineY);
  context.lineTo(settings.width - settings.marginRight, lineY);
  context.stroke();

  if (footerTitle) {
    context.textAlign = 'left';
    context.textBaseline = 'top';
    context.fillStyle = settings.footerTextColor;
    context.font = `400 24px ${settings.fontFamily}`;
    const availableWidth = settings.width - settings.marginLeft - settings.marginRight - 150;
    let fittedTitle = footerTitle;
    while (fittedTitle.length && context.measureText(fittedTitle + '…').width > availableWidth) {
      fittedTitle = Array.from(fittedTitle).slice(0, -1).join('');
    }
    context.fillText(fittedTitle === footerTitle ? footerTitle : fittedTitle + '…', settings.marginLeft, textY);
  }
  context.restore();
  drawPageNumber(context, page, settings, totalPages);
}

function isDarkBackground(hexColor) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(hexColor || '').trim());
  if (!match) return false;
  const value = parseInt(match[1], 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
}

export function computeCoverCrop(sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const srcW = Math.max(1, Number(sourceWidth) || targetWidth);
  const srcH = Math.max(1, Number(sourceHeight) || targetHeight);
  const targetRatio = Math.max(1, targetWidth) / Math.max(1, targetHeight);
  const sourceRatio = srcW / srcH;

  if (Math.abs(sourceRatio - targetRatio) < 0.001) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  }

  if (sourceRatio > targetRatio) {
    const sw = srcH * targetRatio;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
  }

  const sh = srcW / targetRatio;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}

function roundedRectPath(context, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(Number(radius) || 0, width / 2, height / 2));
  context.beginPath();
  if (r <= 0) {
    context.rect(x, y, width, height);
    context.closePath();
    return;
  }
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function drawImageBlock(context, block, settings) {
  const image = settings.images?.[block.id]?.image;
  const imageX = block.imageX ?? block.x;
  const imageY = block.imageY ?? block.y;
  const imageWidth = block.imageWidth ?? block.width;
  const imageHeight = block.imageHeight ?? block.height;
  const style = block.style || 'clean';
  const radius = block.bleed ? 0 : Math.max(0, Number(block.radius) || 0);
  const dark = isDarkBackground(settings.backgroundColor);

  // Draw outer gallery/card mat frame when style is 'card' (non-bleed).
  if (style === 'card' && !block.bleed) {
    const cardRadius = radius > 0 ? Math.min(28, radius + 6) : 6;
    context.save();
    context.shadowColor = dark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(20, 32, 26, 0.12)';
    context.shadowBlur = dark ? 28 : 26;
    context.shadowOffsetX = 0;
    context.shadowOffsetY = dark ? 10 : 9;
    const isPureWhite = String(settings.backgroundColor || '').toLowerCase() === '#ffffff';
    context.fillStyle = dark ? 'rgba(255, 255, 255, 0.065)' : isPureWhite ? '#f8f8f6' : '#ffffff';
    roundedRectPath(context, block.x, block.y, block.width, block.height, cardRadius);
    context.fill();
    context.restore();

    context.save();
    context.strokeStyle = dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(24, 38, 30, 0.10)';
    context.lineWidth = 1.5;
    roundedRectPath(context, block.x, block.y, block.width, block.height, cardRadius);
    context.stroke();
    context.restore();
  } else if (style === 'shadow' && !block.bleed) {
    context.save();
    context.shadowColor = dark ? 'rgba(0, 0, 0, 0.52)' : 'rgba(18, 32, 25, 0.22)';
    context.shadowBlur = 34;
    context.shadowOffsetX = 0;
    context.shadowOffsetY = 14;
    context.fillStyle = settings.backgroundColor;
    roundedRectPath(context, imageX, imageY, imageWidth, imageHeight, radius);
    context.fill();
    context.restore();
  }

  if (image) {
    context.save();
    if (radius > 0) {
      roundedRectPath(context, imageX, imageY, imageWidth, imageHeight, radius);
      context.clip();
    }
    const srcW = image.naturalWidth || image.width || imageWidth;
    const srcH = image.naturalHeight || image.height || imageHeight;
    const baseRect = resolveImageSourceRect(srcW, srcH, block.crop);
    if (block.aspect && block.aspect !== 'original') {
      const inner = computeCoverCrop(baseRect.sw, baseRect.sh, imageWidth, imageHeight);
      context.drawImage(
        image,
        baseRect.sx + inner.sx,
        baseRect.sy + inner.sy,
        inner.sw,
        inner.sh,
        imageX,
        imageY,
        imageWidth,
        imageHeight,
      );
    } else if (block.crop) {
      context.drawImage(
        image,
        baseRect.sx,
        baseRect.sy,
        baseRect.sw,
        baseRect.sh,
        imageX,
        imageY,
        imageWidth,
        imageHeight,
      );
    } else {
      context.drawImage(image, imageX, imageY, imageWidth, imageHeight);
    }
    context.restore();
  } else {
    context.save();
    roundedRectPath(context, imageX, imageY, imageWidth, imageHeight, radius);
    context.strokeStyle = '#d0d0ca';
    context.lineWidth = 2;
    context.stroke();
    context.fillStyle = '#777';
    context.font = `400 28px ${settings.fontFamily}`;
    context.fillText('图片未加载', imageX + 24, imageY + 24);
    context.restore();
  }

  if (style === 'border' && !block.bleed) {
    context.save();
    context.strokeStyle = settings.footerLineColor || (dark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)');
    context.lineWidth = 2;
    roundedRectPath(context, imageX, imageY, imageWidth, imageHeight, radius);
    context.stroke();
    context.restore();
  }

  if (block.captionLines?.length && block.captionY !== null && block.captionY !== undefined) {
    context.save();
    context.fillStyle = settings.footerTextColor;
    context.font = `400 ${block.captionFontSize || 26}px ${settings.fontFamily}`;
    context.textBaseline = 'top';
    const align = block.align || 'center';
    const captionLeft = block.bleed ? settings.marginLeft : imageX;
    const captionRight = block.bleed ? settings.width - settings.marginRight : imageX + imageWidth;
    let captionX;
    if (align === 'left') {
      context.textAlign = 'left';
      captionX = captionLeft;
    } else if (align === 'right') {
      context.textAlign = 'right';
      captionX = captionRight;
    } else {
      context.textAlign = 'center';
      captionX = (captionLeft + captionRight) / 2;
    }
    let lineY = block.captionY;
    for (const line of block.captionLines) {
      context.fillText(line, captionX, lineY);
      lineY += block.captionLineHeight || 38;
    }
    context.restore();
  }

  context.fillStyle = settings.textColor;
}

export function drawPage(page, settings, avatarImage, totalPages = page.index + 1) {
  const scale = Math.max(1, Math.min(2, Number(settings.outputScale) || 1));
  const canvas = makeCanvas(Math.round(settings.width * scale), Math.round(settings.height * scale));
  const context = canvas.getContext('2d');
  if (scale !== 1) context.scale(scale, scale);

  context.fillStyle = settings.backgroundColor;
  context.fillRect(0, 0, settings.width, settings.height);

  if (page.hasAuthorHeader) {
    drawFirstPageHeader(context, settings, avatarImage);
  }

  context.textBaseline = 'top';
  context.fontKerning = 'normal';
  context.letterSpacing = '0px';
  context.fillStyle = settings.textColor;
  for (const block of page.blocks) {
    if (block.type === 'spacer') {
      continue;
    }

    if (block.type === 'image') {
      drawImageBlock(context, block, settings);
      continue;
    }

    if (block.type === 'code') {
      context.fillStyle = settings.codeBackgroundColor;
      context.fillRect(block.x, block.y, block.width, block.height);
      context.strokeStyle = settings.codeBorderColor;
      context.lineWidth = 2;
      context.strokeRect(block.x, block.y, block.width, block.height);

      context.fillStyle = settings.codeTextColor;
      context.font = `400 ${settings.codeFontSize}px ${settings.codeFontFamily}`;
      let lineY = block.y + settings.codePaddingY;
      for (const line of block.lines) {
        context.fillText(line.text, block.x + settings.codePaddingX, lineY);
        lineY += settings.codeLineHeight;
      }
      context.fillStyle = settings.textColor;
      continue;
    }

    if (block.type === 'heading') {
      context.fillStyle = settings.accentColor;
      context.fillRect(settings.marginLeft, block.y + 4, settings.headingBarWidth, settings.headingFontSize);
      let x = block.x;
      const runs = block.runs?.length ? block.runs : [block];
      for (const run of runs) {
        context.font = `${run.fontWeight ?? block.fontWeight} ${run.fontSize ?? block.fontSize}px ${settings.fontFamily}`;
        context.fillText(run.text, x, block.y);
        x += context.measureText(run.text).width;
      }
      context.fillStyle = settings.textColor;
      continue;
    }

    if (block.type === 'quote') {
      context.fillStyle = settings.quoteColor;
      context.fillRect(block.barX, block.y, block.barWidth, settings.lineHeight);
      let x = block.x;
      const runs = block.runs?.length ? block.runs : [block];
      for (const run of runs) {
        const fontWeight = run.fontWeight ?? block.fontWeight ?? settings.quoteFontWeight;
        const fontSize = run.fontSize ?? block.fontSize ?? settings.fontSize;
        context.font = `${fontWeight} ${fontSize}px ${settings.fontFamily}`;
        context.fillText(run.text, x, block.y);
        x += context.measureText(run.text).width;
      }
      context.fillStyle = settings.textColor;
      continue;
    }

    let x = block.x;
    const runs = block.runs?.length ? block.runs : [block];
    for (const run of runs) {
      context.font = `${run.fontWeight ?? block.fontWeight} ${run.fontSize ?? block.fontSize}px ${settings.fontFamily}`;
      context.fillText(run.text, x, block.y);
      x += context.measureText(run.text).width;
    }
  }

  drawFooter(context, page, settings, totalPages);

  return canvas;
}

export function renderArticle(text, rawSettings, avatarImage) {
  const settings = createDefaultSettings(rawSettings);
  const measureText = makeCanvasMeasurer(settings);
  const pages = layoutArticle(text, settings, measureText);
  return {
    settings,
    pages,
    canvases: pages.map((page) => drawPage(page, settings, avatarImage, pages.length)),
  };
}

export function downloadCanvas(canvas, filename) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, 'image/png');
}
