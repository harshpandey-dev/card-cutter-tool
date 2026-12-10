import {
  unlockAndExtract,
  buildA4Pdf,
  build4x6Pdf,
  buildCardAreaPdf,
  buildSingleCardPdf,
} from './pdfProcessor.js';

const PREF_TAB_KEY = 'card_cutter_preview_tab';
const A4_PER_PAGE = 4;

const state = {
  pendingFile: null,
  cards: [], // { id, baseName, decryptedBytes, frontPngBlob, backPngBlob, frontUrl, backUrl }
  selectedCardId: null,
};

// DOM references
const uploadSection = document.getElementById('upload-section');
const resultSection = document.getElementById('result-section');
const unlockForm = document.getElementById('unlock-form');
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('pdf-file');
const fileLabelText = document.getElementById('file-label-text');
const passwordInput = document.getElementById('pdf-password');
const passwordGroup = document.getElementById('password-group');
const passwordErrorText = document.getElementById('password-error-text');
const togglePasswordBtn = document.getElementById('toggle-password');
const unlockBtn = document.getElementById('unlock-btn');
const globalError = document.getElementById('global-error');
const announcer = document.getElementById('live-announcer');

const backToBatchBtn = document.getElementById('back-to-batch-btn');
const backBatchCount = document.getElementById('back-batch-count');
const addMoreBtn = document.getElementById('add-more-btn');
const restartBtn = document.getElementById('restart-btn');
const batchSummary = document.getElementById('batch-summary');
const batchList = document.getElementById('batch-list');

const tabA4 = document.getElementById('tab-a4');
const tab4x6 = document.getElementById('tab-4x6');
const previewA4 = document.getElementById('preview-a4');
const preview4x6 = document.getElementById('preview-4x6');

const btnPrintA4 = document.getElementById('btn-print-a4');
const btnPrint4x6 = document.getElementById('btn-print-4x6');
const btnDownloadMenu = document.getElementById('btn-download-menu');
const downloadDropdown = document.getElementById('download-dropdown');

function announce(msg) {
  announcer.textContent = '';
  setTimeout(() => {
    announcer.textContent = msg;
  }, 50);
}

// Always force password input to UPPERCASE while preserving caret position
passwordInput.addEventListener('input', () => {
  const start = passwordInput.selectionStart;
  const end = passwordInput.selectionEnd;
  const upper = passwordInput.value.toUpperCase();
  if (passwordInput.value !== upper) {
    passwordInput.value = upper;
    if (start !== null && end !== null) {
      passwordInput.setSelectionRange(start, end);
    }
  }
  clearPasswordError();
});

// Show/hide password toggle
togglePasswordBtn.addEventListener('click', () => {
  const isHidden = passwordInput.type === 'password';
  passwordInput.type = isHidden ? 'text' : 'password';
  togglePasswordBtn.setAttribute('aria-pressed', String(isHidden));
  togglePasswordBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
  togglePasswordBtn.textContent = isHidden ? 'Hide' : 'Show';
});

function handleSelectedFile(file) {
  if (!file) return;
  if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    showGlobalError('Please select a valid PDF file.');
    return;
  }
  state.pendingFile = file;
  fileLabelText.textContent = `Selected: ${file.name}`;
  dropZone.classList.add('has-file');
  fileInput.setAttribute('aria-invalid', 'false');
  fileInput.closest('.form-group').classList.remove('has-error');
  hideGlobalError();
}

fileInput.addEventListener('change', () => {
  if (fileInput.files?.[0]) {
    handleSelectedFile(fileInput.files[0]);
  }
});

['dragenter', 'dragover'].forEach((evt) => {
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.add('is-dragover');
  });
});

['dragleave', 'drop'].forEach((evt) => {
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.remove('is-dragover');
  });
});

dropZone.addEventListener('drop', (e) => {
  const droppedFile = e.dataTransfer?.files?.[0];
  if (droppedFile) {
    try {
      const dt = new DataTransfer();
      dt.items.add(droppedFile);
      fileInput.files = dt.files;
    } catch {
      // Fallback uses state.pendingFile directly
    }
    handleSelectedFile(droppedFile);
  }
});

function showGlobalError(msg) {
  globalError.textContent = msg;
  globalError.hidden = false;
  announce(msg);
}

function hideGlobalError() {
  globalError.hidden = true;
  globalError.textContent = '';
}

function showPasswordError(msg) {
  passwordErrorText.textContent = msg;
  passwordGroup.classList.add('has-error');
  passwordInput.classList.add('user-invalid-fallback');
  passwordInput.setAttribute('aria-invalid', 'true');
  passwordInput.setAttribute('aria-describedby', 'password-hint password-error');
  announce(msg);
}

function clearPasswordError() {
  passwordGroup.classList.remove('has-error');
  passwordInput.classList.remove('user-invalid-fallback');
  passwordInput.setAttribute('aria-invalid', 'false');
  passwordInput.setAttribute('aria-describedby', 'password-hint');
}

function resetUploadFormOnly() {
  state.pendingFile = null;
  unlockForm.reset();
  passwordInput.type = 'password';
  togglePasswordBtn.setAttribute('aria-pressed', 'false');
  togglePasswordBtn.textContent = 'Show';
  fileLabelText.textContent = 'Click to choose PDF or drag & drop here';
  dropZone.classList.remove('has-file');
  clearPasswordError();
  hideGlobalError();
}

function showUploadView() {
  resetUploadFormOnly();
  const hasCards = state.cards.length > 0;
  backToBatchBtn.hidden = !hasCards;
  backBatchCount.textContent = String(state.cards.length);
  resultSection.hidden = true;
  uploadSection.hidden = false;
  fileInput.focus();
}

function showResultView() {
  uploadSection.hidden = true;
  resultSection.hidden = false;
  renderBatchAndPreviews();
  const savedTab = localStorage.getItem(PREF_TAB_KEY) || 'a4';
  switchPreviewTab(savedTab);
}

// Form submission -> Unlock & Add Card to Batch
unlockForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideGlobalError();
  clearPasswordError();

  if (!state.pendingFile) {
    fileInput.closest('.form-group').classList.add('has-error');
    fileInput.setAttribute('aria-invalid', 'true');
    fileInput.focus();
    announce('Please select an eAadhaar PDF file.');
    return;
  }

  unlockBtn.disabled = true;
  unlockBtn.textContent = 'Unlocking & Cutting...';

  try {
    const arrayBuf = await state.pendingFile.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    const result = await unlockAndExtract(bytes, passwordInput.value);

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const baseName = state.pendingFile.name.replace(/\.pdf$/i, '') || `aadhaar_${state.cards.length + 1}`;

    state.cards.push({
      id,
      baseName,
      copies: 1,
      decryptedBytes: result.decryptedBytes,
      frontPngBlob: result.frontPngBlob,
      backPngBlob: result.backPngBlob,
      frontUrl: URL.createObjectURL(result.frontPngBlob),
      backUrl: URL.createObjectURL(result.backPngBlob),
    });
    state.selectedCardId = id;

    showResultView();
    announce(`Card added. Total cards: ${state.cards.length}.`);
  } catch (err) {
    if (err.message === 'PASSWORD_REQUIRED') {
      showPasswordError('This PDF is password protected. Please enter the password.');
      passwordInput.focus();
    } else if (err.message === 'WRONG_PASSWORD') {
      showPasswordError('Incorrect password. Remember: usually first 4 letters in CAPITALS + birth year.');
      passwordInput.focus();
      passwordInput.select();
    } else {
      console.error(err);
      showGlobalError('Could not process this PDF. Please make sure it is a valid eAadhaar PDF.');
    }
  } finally {
    unlockBtn.disabled = false;
    unlockBtn.textContent = 'Unlock & Cut Card';
  }
});

function expandCards() {
  const expanded = [];
  for (const card of state.cards) {
    const n = Math.max(1, card.copies || 1);
    for (let k = 0; k < n; k++) {
      expanded.push(card);
    }
  }
  return expanded;
}

// Render Batch Queue Chips + Multi-Page A4 & Multi-Sheet 4x6 Previews
function renderBatchAndPreviews() {
  const expandedCards = expandCards();
  const count = expandedCards.length;
  const a4Pages = Math.max(1, Math.ceil(count / A4_PER_PAGE));

  batchSummary.textContent = `${count} ${count === 1 ? 'card' : 'cards'} total \u2022 ${a4Pages} A4 ${a4Pages === 1 ? 'page' : 'pages'} / ${count} 4\u00d76 ${count === 1 ? 'sheet' : 'sheets'}`;

  // Chips
  batchList.replaceChildren();
  state.cards.forEach((card, idx) => {
    const chip = document.createElement('div');
    chip.className = `batch-chip${card.id === state.selectedCardId ? ' is-selected' : ''}`;

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'batch-chip-select';
    selectBtn.title = `Select ${card.baseName}`;

    const thumb = document.createElement('img');
    thumb.className = 'batch-chip-thumb';
    thumb.src = card.frontUrl;
    thumb.alt = '';

    const label = document.createElement('span');
    label.textContent = `#${idx + 1} ${card.baseName}`;

    selectBtn.append(thumb, label);
    selectBtn.addEventListener('click', () => {
      state.selectedCardId = card.id;
      renderBatchAndPreviews();
    });

    // Copies stepper (- 1 +)
    const stepper = document.createElement('div');
    stepper.className = 'copies-stepper';
    stepper.setAttribute('aria-label', `Copies for ${card.baseName}`);

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'copies-btn';
    decBtn.textContent = '\u2212';
    decBtn.title = 'Decrease copies';
    decBtn.setAttribute('aria-label', `Decrease copies of ${card.baseName}`);
    decBtn.disabled = card.copies <= 1;
    decBtn.addEventListener('click', () => {
      if (card.copies > 1) {
        card.copies -= 1;
        renderBatchAndPreviews();
      }
    });

    const countSpan = document.createElement('span');
    countSpan.className = 'copies-count';
    countSpan.textContent = `${card.copies}\u00d7`;
    countSpan.title = `${card.copies} ${card.copies === 1 ? 'copy' : 'copies'}`;

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'copies-btn';
    incBtn.textContent = '+';
    incBtn.title = 'Add another copy of this card';
    incBtn.setAttribute('aria-label', `Increase copies of ${card.baseName}`);
    incBtn.disabled = card.copies >= 20;
    incBtn.addEventListener('click', () => {
      if (card.copies < 20) {
        card.copies += 1;
        renderBatchAndPreviews();
      }
    });

    stepper.append(decBtn, countSpan, incBtn);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'batch-chip-remove';
    removeBtn.setAttribute('aria-label', `Remove ${card.baseName}`);
    removeBtn.textContent = '\u00d7';
    removeBtn.addEventListener('click', () => removeCard(card.id));

    chip.append(selectBtn, stepper, removeBtn);
    batchList.append(chip);
  });

  // A4 Multi-Page Preview (4 cards per page)
  previewA4.replaceChildren();
  for (let p = 0; p < a4Pages; p++) {
    const pageWrap = document.createElement('div');

    const pageLabel = document.createElement('div');
    pageLabel.className = 'preview-page-label';
    pageLabel.textContent = `A4 Page ${p + 1} of ${a4Pages}`;

    const sheet = document.createElement('div');
    sheet.className = 'preview-sheet preview-sheet-a4';

    const rows = document.createElement('div');
    rows.className = 'preview-a4-rows';

    const slice = expandedCards.slice(p * A4_PER_PAGE, (p + 1) * A4_PER_PAGE);
    slice.forEach((card) => {
      const row = document.createElement('div');
      row.className = 'preview-a4-top';

      const frontSlot = document.createElement('div');
      frontSlot.className = 'preview-card-slot';
      const frontImg = document.createElement('img');
      frontImg.src = card.frontUrl;
      frontImg.alt = `${card.baseName} Front`;
      frontSlot.append(frontImg);

      const fold = document.createElement('div');
      fold.className = 'fold-line-v';
      fold.setAttribute('aria-hidden', 'true');

      const backSlot = document.createElement('div');
      backSlot.className = 'preview-card-slot';
      const backImg = document.createElement('img');
      backImg.src = card.backUrl;
      backImg.alt = `${card.baseName} Back`;
      backSlot.append(backImg);

      row.append(frontSlot, fold, backSlot);
      rows.append(row);
    });

    sheet.append(rows);

    if (slice.length < A4_PER_PAGE) {
      const rest = document.createElement('div');
      rest.className = 'preview-a4-rest';
      rest.setAttribute('aria-hidden', 'true');
      const restSpan = document.createElement('span');
      restSpan.textContent = `Space for ${A4_PER_PAGE - slice.length} more card(s) or reuse later`;
      rest.append(restSpan);
      sheet.append(rest);
    }

    pageWrap.append(pageLabel, sheet);
    previewA4.append(pageWrap);
  }

  // 4x6 Multi-Sheet Preview (1 sheet per card)
  preview4x6.replaceChildren();
  expandedCards.forEach((card, idx) => {
    const sheetWrap = document.createElement('div');

    const sheetLabel = document.createElement('div');
    sheetLabel.className = 'preview-page-label';
    sheetLabel.textContent = `4\u00d76 Sheet ${idx + 1} of ${count}`;

    const sheet = document.createElement('div');
    sheet.className = 'preview-sheet preview-sheet-4x6';

    const frontSlot = document.createElement('div');
    frontSlot.className = 'preview-card-slot';
    const frontImg = document.createElement('img');
    frontImg.src = card.frontUrl;
    frontImg.alt = `${card.baseName} Front`;
    frontSlot.append(frontImg);

    const fold = document.createElement('div');
    fold.className = 'fold-line-h';
    fold.setAttribute('aria-hidden', 'true');

    const backSlot = document.createElement('div');
    backSlot.className = 'preview-card-slot is-inverted';
    const backImg = document.createElement('img');
    backImg.src = card.backUrl;
    backImg.alt = `${card.baseName} Back (Inverted for folding)`;
    backSlot.append(backImg);

    sheet.append(frontSlot, fold, backSlot);
    sheetWrap.append(sheetLabel, sheet);
    preview4x6.append(sheetWrap);
  });
}

function removeCard(id) {
  const idx = state.cards.findIndex((c) => c.id === id);
  if (idx === -1) return;
  const [removed] = state.cards.splice(idx, 1);
  URL.revokeObjectURL(removed.frontUrl);
  URL.revokeObjectURL(removed.backUrl);

  if (state.cards.length === 0) {
    state.selectedCardId = null;
    showUploadView();
    return;
  }

  if (state.selectedCardId === id) {
    state.selectedCardId = state.cards[state.cards.length - 1].id;
  }
  renderBatchAndPreviews();
  announce(`Removed ${removed.baseName}. ${state.cards.length} card(s) remaining.`);
}

addMoreBtn.addEventListener('click', () => {
  showUploadView();
});

backToBatchBtn.addEventListener('click', () => {
  if (state.cards.length > 0) {
    showResultView();
  }
});

// Preview Tabs
function switchPreviewTab(mode) {
  const isA4 = mode !== '4x6';
  tabA4.classList.toggle('is-active', isA4);
  tabA4.setAttribute('aria-selected', String(isA4));
  tab4x6.classList.toggle('is-active', !isA4);
  tab4x6.setAttribute('aria-selected', String(!isA4));
  previewA4.hidden = !isA4;
  preview4x6.hidden = isA4;
  localStorage.setItem(PREF_TAB_KEY, isA4 ? 'a4' : '4x6');
}

tabA4.addEventListener('click', () => switchPreviewTab('a4'));
tab4x6.addEventListener('click', () => switchPreviewTab('4x6'));

// Print helper using hidden iframe with pure-vector PDF blob
async function printPdfBytes(pdfBytes, triggerBtn, originalLabel) {
  triggerBtn.disabled = true;
  triggerBtn.textContent = 'Preparing Print...';

  try {
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;

    iframe.onload = () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch {
        window.open(url, '_blank', 'noopener');
      }
      setTimeout(() => {
        URL.revokeObjectURL(url);
        iframe.remove();
      }, 60_000);
    };

    document.body.appendChild(iframe);
  } finally {
    triggerBtn.disabled = false;
    triggerBtn.textContent = originalLabel;
  }
}

btnPrintA4.addEventListener('click', async () => {
  if (state.cards.length === 0) return;
  const pdfBytes = await buildA4Pdf(expandCards());
  await printPdfBytes(pdfBytes, btnPrintA4, 'Print A4');
});

btnPrint4x6.addEventListener('click', async () => {
  if (state.cards.length === 0) return;
  const pdfBytes = await build4x6Pdf(expandCards());
  await printPdfBytes(pdfBytes, btnPrint4x6, 'Print 4\u00d76');
});

// Download Dropdown Menu
function setDropdownOpen(open) {
  downloadDropdown.hidden = !open;
  btnDownloadMenu.setAttribute('aria-expanded', String(open));
}

btnDownloadMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  setDropdownOpen(downloadDropdown.hidden);
});

document.addEventListener('click', (e) => {
  if (!downloadDropdown.hidden && !downloadDropdown.contains(e.target) && e.target !== btnDownloadMenu) {
    setDropdownOpen(false);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !downloadDropdown.hidden) {
    setDropdownOpen(false);
    btnDownloadMenu.focus();
  }
});

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function getSelectedCard() {
  return state.cards.find((c) => c.id === state.selectedCardId) || state.cards[0];
}

downloadDropdown.addEventListener('click', async (e) => {
  const item = e.target.closest('[data-dl]');
  if (!item || state.cards.length === 0) return;

  const type = item.dataset.dl;
  setDropdownOpen(false);

  const expanded = expandCards();
  const selected = getSelectedCard();
  const batchPrefix = expanded.length > 1 ? `aadhaar_batch_${expanded.length}` : selected.baseName;

  if (type === 'a4-pdf') {
    const bytes = await buildA4Pdf(expanded);
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${batchPrefix}_A4.pdf`);
  } else if (type === '4x6-pdf') {
    const bytes = await build4x6Pdf(expanded);
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${batchPrefix}_4x6.pdf`);
  } else if (type === 'card-area-pdf') {
    const bytes = await buildCardAreaPdf(expanded);
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${batchPrefix}_card_area.pdf`);
  } else if (type === 'front-pdf') {
    const bytes = await buildSingleCardPdf(selected.decryptedBytes, 'front');
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${selected.baseName}_front.pdf`);
  } else if (type === 'back-pdf') {
    const bytes = await buildSingleCardPdf(selected.decryptedBytes, 'back');
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${selected.baseName}_back.pdf`);
  } else if (type === 'front-png') {
    triggerDownload(selected.frontPngBlob, `${selected.baseName}_front.png`);
  } else if (type === 'back-png') {
    triggerDownload(selected.backPngBlob, `${selected.baseName}_back.png`);
  } else if (type === 'both-png') {
    triggerDownload(selected.frontPngBlob, `${selected.baseName}_front.png`);
    setTimeout(() => {
      triggerDownload(selected.backPngBlob, `${selected.baseName}_back.png`);
    }, 250);
  }
});

// Start Over (clears entire batch)
restartBtn.addEventListener('click', () => {
  state.cards.forEach((c) => {
    URL.revokeObjectURL(c.frontUrl);
    URL.revokeObjectURL(c.backUrl);
  });
  state.cards = [];
  state.selectedCardId = null;
  setDropdownOpen(false);
  showUploadView();
  announce('Reset complete. Ready for a new PDF.');
});
