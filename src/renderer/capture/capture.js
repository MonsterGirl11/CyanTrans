'use strict';

const TARGET_SAMPLE_RATE = 24000;

let session = null;
let stopping = false;

function sendState(state, detail = '', extra = {}) {
  window.cyantransCapture.sendState({
    state,
    detail,
    source: session?.source || null,
    timestamp: Date.now(),
    ...extra,
  });
}

function describeMediaError(error, source) {
  const name = error?.name || 'Error';
  const message = error?.message || String(error);

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (source === 'system') {
      return [
        '系统声音捕获权限被拒绝。',
        'Windows：请在系统设置中允许屏幕捕获；macOS：请在“隐私与安全性 → 屏幕录制”中授权后重启应用。',
      ].join(' ');
    }
    return [
      '麦克风权限被拒绝。',
      '请在 Windows“设置 → 隐私和安全性 → 麦克风”中允许桌面应用访问，然后重试。',
    ].join(' ');
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return source === 'system' ? '没有找到可用的系统音频设备。' : '没有找到可用的麦克风。请连接麦克风后重试。';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return '音频设备正被其他程序独占或暂时不可用。请关闭占用设备的程序后重试。';
  }
  if (/loopback|system audio/iu.test(message)) {
    return `系统声音回环不可用：${message}。Windows 需要可用的默认播放设备。`;
  }
  return `音频捕获失败（${name}）：${message}`;
}

async function getMicrophoneStream(options = {}) {
  const audioConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
  };
  if (options.microphoneId && options.microphoneId !== 'default') {
    audioConstraints.deviceId = { exact: options.microphoneId };
  }
  return navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
}

async function getSystemAudioStream() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 1 },
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  const audioTrack = stream.getAudioTracks()[0];
  if (!audioTrack) {
    for (const track of stream.getTracks()) track.stop();
    throw new Error(
      window.cyantransCapture.platform === 'darwin'
        ? '当前系统未返回系统音频轨道。请在“隐私与安全性 → 屏幕录制”授权后重启，或切换到麦克风输入。'
        : '当前系统未返回系统音频轨道（loopback）。请确认默认播放设备可用。',
    );
  }
  return stream;
}

async function createCaptureGraph(stream) {
  const audioContext = new AudioContext({
    sampleRate: TARGET_SAMPLE_RATE,
    latencyHint: 'interactive',
  });

  if (audioContext.sampleRate !== TARGET_SAMPLE_RATE) {
    await audioContext.close();
    throw new Error(
      `音频引擎不支持 24 kHz 采样（当前 ${audioContext.sampleRate} Hz）。请切换到其他默认播放设备后重试。`,
    );
  }

  await audioContext.audioWorklet.addModule('pcm-capture-worklet.js');
  const sourceNode = audioContext.createMediaStreamSource(stream);
  const worklet = new AudioWorkletNode(audioContext, 'fuyi-pcm-capture', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
  });
  // A zero-gain sink keeps the graph alive without playing captured audio.
  const silentSink = audioContext.createGain();
  silentSink.gain.value = 0;
  sourceNode.connect(worklet);
  worklet.connect(silentSink);
  silentSink.connect(audioContext.destination);
  await audioContext.resume();

  return { audioContext, sourceNode, worklet, silentSink };
}

async function stopCapture() {
  if (!session) return;
  stopping = true;
  const active = session;
  session = null;
  try {
    active.worklet?.port?.close();
    active.worklet?.disconnect();
    active.silentSink?.disconnect();
    active.sourceNode?.disconnect();
    for (const track of active.stream.getTracks()) track.stop();
    if (active.audioContext && active.audioContext.state !== 'closed') {
      await active.audioContext.close().catch(() => {});
    }
  } finally {
    stopping = false;
  }
}

async function startCapture(message) {
  await stopCapture();
  const source = message.source === 'system' ? 'system' : 'mic';
  const platform = window.cyantransCapture.platform;
  console.info(`[capture] starting ${source}`);

  if (source === 'system' && platform !== 'win32' && platform !== 'darwin') {
    throw new Error('当前平台不支持系统音频回环。请切换到麦克风输入。');
  }

  sendState('starting', source === 'system' ? '正在捕获系统音频…' : '正在打开麦克风…', {
    source,
  });

  let stream;
  try {
    stream = source === 'system' ? await getSystemAudioStream() : await getMicrophoneStream(message);
  } catch (error) {
    throw new Error(describeMediaError(error, source));
  }

  const audioTrack = stream.getAudioTracks()[0];
  if (!audioTrack) {
    for (const track of stream.getTracks()) track.stop();
    throw new Error('音频流中没有音频轨道。');
  }

  let graph;
  try {
    graph = await createCaptureGraph(stream);
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    throw new Error(describeMediaError(error, source));
  }

  // Video is only requested to satisfy Chromium's display-capture API. The
  // loopback audio track is independent, so release the video track.
  for (const track of stream.getVideoTracks()) track.stop();

  session = {
    source,
    stream,
    audioTrack,
    ...graph,
  };

  let resolveFirstFrame;
  let rejectFirstFrame;
  const firstFrame = new Promise((resolve, reject) => {
    resolveFirstFrame = resolve;
    rejectFirstFrame = reject;
  });
  const firstFrameTimer = setTimeout(() => {
    rejectFirstFrame(new Error('音频引擎没有产生采样，请检查默认播放设备。'));
  }, 4000);

  session.worklet.port.onmessage = (event) => {
    if (!session) return;
    const { pcm, rms, peak, sampleRate: actualSampleRate, frameSamples } = event.data || {};
    if (!pcm) return;
    resolveFirstFrame?.();
    resolveFirstFrame = null;
    window.cyantransCapture.sendAudio({
      pcm,
      rms,
      peak,
      sampleRate: actualSampleRate,
      frameSamples,
      source,
    });
  };

  audioTrack.addEventListener('ended', () => {
    if (!session || stopping) return;
    sendState('ended', '音频源已停止（设备断开或捕获被系统终止）。', { source });
    stopCapture();
  });

  try {
    await firstFrame;
    clearTimeout(firstFrameTimer);
  } catch (error) {
    clearTimeout(firstFrameTimer);
    await stopCapture();
    throw error;
  }

  const settings = audioTrack.getSettings?.() || {};
  console.info(`[capture] first frame received at ${graph.audioContext.sampleRate} Hz`);
  sendState('capturing', source === 'system' ? '系统声音捕获中' : '麦克风捕获中', {
    source,
    sampleRate: graph.audioContext.sampleRate,
    channelCount: settings.channelCount || null,
    trackLabel: audioTrack.label || '',
  });

  return {
    source,
    sampleRate: graph.audioContext.sampleRate,
    channelCount: settings.channelCount || null,
    trackLabel: audioTrack.label || '',
    deviceId: settings.deviceId || null,
  };
}

navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (!session || stopping) return;
  sendState('devicechange', '音频设备已变更，会话需要重新开始。', {
    source: session.source,
  });
});

window.cyantransCapture.onCommand(async (message) => {
  if (!message || !message.command) return;
  const { requestId, command } = message;

  try {
    if (command === 'start') {
      const info = await startCapture(message);
      window.cyantransCapture.respond({ requestId, ok: true, ...info });
      return;
    }
    if (command === 'stop') {
      await stopCapture();
      window.cyantransCapture.respond({ requestId, ok: true });
      return;
    }
    if (command === 'list-devices') {
      const devices = await navigator.mediaDevices.enumerateDevices();
      window.cyantransCapture.respond({
        requestId,
        ok: true,
        devices: devices
          .filter((device) => device.kind === 'audioinput')
          .map((device) => ({
            deviceId: device.deviceId,
            label: device.label || '麦克风',
            groupId: device.groupId,
          })),
      });
      return;
    }
    window.cyantransCapture.respond({ requestId, ok: false, error: `未知命令：${command}` });
  } catch (error) {
    const detail = error?.message || String(error);
    sendState('error', detail, { source: message.source || null });
    window.cyantransCapture.respond({ requestId, ok: false, error: detail });
  }
});
