import {
  unlockAndExtract,
  buildA4Pdf,
  build4x6Pdf,
  buildCardAreaPdf,
  buildSingleCardPdf,
} from './pdfProcessor.js';

const PREF_TAB_KEY = 'card_cutter_preview_tab';

const state = {
  file: null,
  baseName: 'aadhaar',
  decryptedBytes: null,
  frontPngBlob: null,
  backPngBlob: null,
  frontUrl: null,
  backUrl: null,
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

const restartBtn = document.getElementById('restart-btn');
const tabA4 = document.getElementById('tab-a4');
const tab4x6 = document.getElementById('tab-4x6');
const previewA4 = document.getElementById('preview-a4');
const preview4x6 = document.getElementById('preview-4x6');

const imgFrontA4 = document.getElementById('img-front-a4');
const imgBackA4 = document.getElementById('img-back-a4');
const imgFront4x6 = document.getElementById('img-front-4x6');
const imgBack4x6 = document.getElementById('img-back-4x6');

const btnPrintA4 = document.getElementById('btn-print-a4');
const btnPrint4x6 = document.getElementById('btn-print-4x6');
const btnDownloadMenu = document.getElementById('btn-download-menu');
const downloadDropdown = document.getElementById('download-dropdown');

// Polite live announcement helper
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

// File selection & drag-and-drop
function handleSelectedFile(file) {
  if (!file) return;
  if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    showGlobalError('Please select a valid PDF file.');
    return;
  }
  state.file = file;
  state.baseName = file.name.replace(/\.pdf$/i, '') || 'aadhaar';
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
    // Sync DataTransfer to input if supported
    try {
      const dt = new DataTransfer();
      dt.items.add(droppedFile);
      fileInput.files = dt.files;
    } catch {
      // Fallback uses state.file directly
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

// Form submission -> Unlock & Cut
unlockForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideGlobalError();
  clearPasswordError();

  if (!state.file) {
    fileInput.closest('.form-group').classList.add('has-error');
    fileInput.setAttribute('aria-invalid', 'true');
    fileInput.focus();
    announce('Please select an eAadhaar PDF file.');
    return;
  }

  unlockBtn.disabled = true;
  unlockBtn.textContent = 'Unlocking & Cutting...';

  try {
    const arrayBuf = await state.file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    const result = await unlockAndExtract(bytes, passwordInput.value);

    revokePreviewUrls();
    state.decryptedBytes = result.decryptedBytes;
    state.frontPngBlob = result.frontPngBlob;
    state.backPngBlob = result.backPngBlob;
    state.frontUrl = URL.createObjectURL(result.frontPngBlob);
    state.backUrl = URL.createObjectURL(result.backPngBlob);

    imgFrontA4.src = state.frontUrl;
    imgBackA4.src = state.backUrl;
    imgFront4x6.src = state.frontUrl;
    imgBack4x6.src = state.backUrl;

    uploadSection.hidden = true;
    resultSection.hidden = false;

    const savedTab = localStorage.getItem(PREF_TAB_KEY) || 'a4';
    switchPreviewTab(savedTab);
    announce('Aadhaar card unlocked and ready to print or download.');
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
  if (!state.decryptedBytes) return;
  const pdfBytes = await buildA4Pdf(state.decryptedBytes);
  await printPdfBytes(pdfBytes, btnPrintA4, 'Print A4');
});

btnPrint4x6.addEventListener('click', async () => {
  if (!state.decryptedBytes) return;
  const pdfBytes = await build4x6Pdf(state.decryptedBytes);
  await printPdfBytes(pdfBytes, btnPrint4x6, 'Print 4×6');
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

downloadDropdown.addEventListener('click', async (e) => {
  const item = e.target.closest('[data-dl]');
  if (!item || !state.decryptedBytes) return;

  const type = item.dataset.dl;
  setDropdownOpen(false);

  const name = state.baseName;

  if (type === 'a4-pdf') {
    const bytes = await buildA4Pdf(state.decryptedBytes);
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${name}_A4.pdf`);
  } else if (type === '4x6-pdf') {
    const bytes = await build4x6Pdf(state.decryptedBytes);
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${name}_4x6.pdf`);
  } else if (type === 'card-area-pdf') {
    const bytes = await buildCardAreaPdf(state.decryptedBytes);
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${name}_card_area.pdf`);
  } else if (type === 'front-pdf') {
    const bytes = await buildSingleCardPdf(state.decryptedBytes, 'front');
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${name}_front.pdf`);
  } else if (type === 'back-pdf') {
    const bytes = await buildSingleCardPdf(state.decryptedBytes, 'back');
    triggerDownload(new Blob([bytes], { type: 'application/pdf' }), `${name}_back.pdf`);
  } else if (type === 'front-png') {
    triggerDownload(state.frontPngBlob, `${name}_front.png`);
  } else if (type === 'back-png') {
    triggerDownload(state.backPngBlob, `${name}_back.png`);
  } else if (type === 'both-png') {
    triggerDownload(state.frontPngBlob, `${name}_front.png`);
    setTimeout(() => {
      triggerDownload(state.backPngBlob, `${name}_back.png`);
    }, 250);
  }
});

// Restart / New PDF
function revokePreviewUrls() {
  if (state.frontUrl) URL.revokeObjectURL(state.frontUrl);
  if (state.backUrl) URL.revokeObjectURL(state.backUrl);
  state.frontUrl = null;
  state.backUrl = null;
}

restartBtn.addEventListener('click', () => {
  revokePreviewUrls();
  state.file = null;
  state.baseName = 'aadhaar';
  state.decryptedBytes = null;
  state.frontPngBlob = null;
  state.backPngBlob = null;

  unlockForm.reset();
  passwordInput.type = 'password';
  togglePasswordBtn.setAttribute('aria-pressed', 'false');
  togglePasswordBtn.textContent = 'Show';
  fileLabelText.textContent = 'Click to choose PDF or drag & drop here';
  dropZone.classList.remove('has-file');
  clearPasswordError();
  hideGlobalError();
  setDropdownOpen(false);

  resultSection.hidden = true;
  uploadSection.hidden = false;
  fileInput.focus();
  announce('Reset complete. Ready for a new PDF.');
});
