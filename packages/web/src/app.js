/**
 * SMDIR Web App - Main Application Logic
 */

document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initPills();
  initStudio();
  initSliders();
});

// ---------------------------------------------------------------------------
// Modality Tabs (Features section)
// ---------------------------------------------------------------------------
function initTabs() {
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;

      tabBtns.forEach(b => b.classList.remove('active'));
      tabPanels.forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      document.getElementById(`tab-${target}`)?.classList.add('active');
    });
  });
}

// ---------------------------------------------------------------------------
// Modality Pills (Studio Sidebar)
// ---------------------------------------------------------------------------
function initPills() {
  const pills = document.querySelectorAll('.pill');
  const paramSections = {
    image: document.getElementById('params-image'),
    video: document.getElementById('params-video'),
    audio: document.getElementById('params-audio'),
    tts: document.getElementById('params-tts'),
    stt: document.getElementById('params-stt')
  };

  const hints = {
    image: '↑ Describe your image',
    video: '↑ Describe your video action or camera movement',
    audio: '↑ Describe the musical style, mood, BPM or sound effect',
    tts: '↑ Enter text to speak aloud',
    stt: '↑ Pass an audio URL below or upload'
  };

  pills.forEach(pill => {
    pill.addEventListener('click', () => {
      const modality = pill.dataset.modality;

      pills.forEach(p => p.classList.remove('active'));
      pill.classList.add('active');

      Object.values(paramSections).forEach(sec => sec?.classList.add('hidden'));
      paramSections[modality]?.classList.remove('hidden');

      const hint = document.getElementById('prompt-hint');
      if (hint && hints[modality]) {
        hint.textContent = hints[modality];
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Sliders Value Bindings
// ---------------------------------------------------------------------------
function initSliders() {
  bindSlider('img-steps', 'img-steps-val');
  bindSlider('vid-duration', 'vid-duration-val');
  bindSlider('aud-duration', 'aud-duration-val');
}

function bindSlider(inputId, valId) {
  const input = document.getElementById(inputId);
  const val = document.getElementById(valId);
  if (input && val) {
    input.addEventListener('input', () => {
      val.textContent = input.value;
    });
  }
}

// ---------------------------------------------------------------------------
// Studio Execution Logic
// ---------------------------------------------------------------------------
function initStudio() {
  const btnGenerate = document.getElementById('btn-generate');
  const btnToggleKey = document.getElementById('btn-toggle-key');
  const apiKeyInput = document.getElementById('studio-apikey');

  btnToggleKey?.addEventListener('click', () => {
    if (apiKeyInput.type === 'password') {
      apiKeyInput.type = 'text';
      btnToggleKey.textContent = '🙈';
    } else {
      apiKeyInput.type = 'password';
      btnToggleKey.textContent = '👁';
    }
  });

  btnGenerate?.addEventListener('click', async () => {
    const provider = document.getElementById('studio-provider').value;
    const apiKey = apiKeyInput.value;
    const prompt = document.getElementById('studio-prompt').value;
    const activePill = document.querySelector('.pill.active')?.dataset.modality || 'image';

    if (!prompt && activePill !== 'stt') {
      showError('Please enter a prompt to generate.');
      return;
    }

    showLoading(true, `Running inference on ${provider.toUpperCase()}...`);

    try {
      // Simulate inference job or call mock backend
      await new Promise(r => setTimeout(r, 2000));

      showOutputResult({
        provider,
        modality: activePill,
        prompt,
        duration: '2.1s'
      });
    } catch (err) {
      showError(err.message || 'Failed to complete generation.');
    }
  });
}

function showLoading(show, msg = 'Generating...') {
  const placeholder = document.getElementById('output-placeholder');
  const result = document.getElementById('output-result');
  const loading = document.getElementById('output-loading');
  const error = document.getElementById('output-error');

  placeholder.classList.add('hidden');
  result.classList.add('hidden');
  error.classList.add('hidden');

  if (show) {
    loading.classList.remove('hidden');
    document.getElementById('loading-text').textContent = msg;
  } else {
    loading.classList.add('hidden');
  }
}

function showError(msg) {
  showLoading(false);
  const error = document.getElementById('output-error');
  document.getElementById('error-message').textContent = msg;
  error.classList.remove('hidden');
}

function showOutputResult(data) {
  showLoading(false);

  const result = document.getElementById('output-result');
  const imgOut = document.getElementById('output-image');
  const txtOut = document.getElementById('output-text');
  const vidOut = document.getElementById('output-video');
  const audOut = document.getElementById('output-audio-player');

  [imgOut, txtOut, vidOut, audOut].forEach(el => el.classList.add('hidden'));

  document.getElementById('result-provider').textContent = data.provider.toUpperCase();
  document.getElementById('result-model').textContent = 'Default Model';
  document.getElementById('result-time').textContent = data.duration;

  if (data.modality === 'image') {
    imgOut.classList.remove('hidden');
    document.getElementById('result-img').src = 'https://picsum.photos/800/450';
  } else if (data.modality === 'stt' || data.modality === 'tts') {
    txtOut.classList.remove('hidden');
    document.getElementById('result-text').textContent = `Generated Output for: "${data.prompt}"`;
  } else {
    txtOut.classList.remove('hidden');
    document.getElementById('result-text').textContent = `Inference completed successfully for ${data.modality}!`;
  }

  result.classList.remove('hidden');
}
