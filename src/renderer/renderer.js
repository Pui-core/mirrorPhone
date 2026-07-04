const mirrorToggleButton = document.getElementById("mirrorToggleButton");

let currentState = null;
let busy = false;
let lastActionFailed = false;

function isReceiverRunning(state) {
  return Boolean(state?.airPlay?.running || state?.webRtc?.running || state?.running);
}

function hasReceiverError(state) {
  return Boolean(state?.error || state?.airPlay?.error || state?.webRtc?.error);
}

function renderButton(state = currentState) {
  const running = isReceiverRunning(state);
  const preparing = Boolean(busy || state?.airPlay?.installing);

  mirrorToggleButton.disabled = preparing;
  mirrorToggleButton.classList.toggle("running", running);
  mirrorToggleButton.classList.toggle("busy", preparing);
  mirrorToggleButton.classList.toggle("error", lastActionFailed);
  mirrorToggleButton.setAttribute("aria-pressed", String(running));

  if (preparing) {
    mirrorToggleButton.textContent = "準備中...";
    return;
  }

  if (running) {
    mirrorToggleButton.textContent = "停止";
    return;
  }

  mirrorToggleButton.textContent = lastActionFailed ? "再試行" : "スタート";
}

function renderState(state) {
  currentState = state;
  renderButton(state);
}

async function refreshStateAfterFailure(error) {
  console.error(error);
  try {
    currentState = await window.mirrorPhone.getState();
  } catch (stateError) {
    console.error(stateError);
  }
  lastActionFailed = true;
}

mirrorToggleButton.addEventListener("click", async () => {
  if (busy) {
    return;
  }

  busy = true;
  lastActionFailed = false;
  renderButton();

  try {
    if (isReceiverRunning(currentState)) {
      currentState = await window.mirrorPhone.stopAll();
    } else {
      currentState = await window.mirrorPhone.startAll();
      lastActionFailed = !isReceiverRunning(currentState) && hasReceiverError(currentState);
    }
  } catch (error) {
    await refreshStateAfterFailure(error);
  } finally {
    busy = false;
    renderButton(currentState);
  }
});

window.mirrorPhone.onState(renderState);
window.mirrorPhone.getState().then(renderState).catch(refreshStateAfterFailure);
