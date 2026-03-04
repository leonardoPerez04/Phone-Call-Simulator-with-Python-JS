const socket = io();
let audioCtx;
let currentToneSource = null;
let cadenceTimer = null; // Temporizador para encender/apagar el sonido
let msgAudio = null;
// Frecuencias y Cadencias (Tiempos en milisegundos)
const TONES = {
    // Tono de invitación (Continuo)
    dial: { f1: 350, f2: 440, on: null, off: null },
    // Ringback/Espera: 2 segundos sonando, 4 segundos silencio
    ringback: { f1: 440, f2: 480, on: 2000, off: 4000 },
    // Ocupado: 0.5 seg sonando, 0.5 seg silencio
    busy: { f1: 480, f2: 620, on: 500, off: 500 },
    // Congestión/Liberado (Aviso de que B colgó): 0.25 seg sonando, 0.25 seg silencio (Rápido)
    congestion: { f1: 480, f2: 620, on: 250, off: 250 },
    dtmf: {
        '1': [697, 1209], '2': [697, 1336], '3': [697, 1447],
        '4': [770, 1209], '5': [770, 1336], '6': [770, 1447],
        '7': [852, 1209], '8': [852, 1336], '9': [852, 1447],
        '*': [941, 1209], '0': [941, 1336], '#': [941, 1447]
    }
};

function initAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
}

/**
 * Nuevo Generador de Tonos con Cadencia (Pulsos de audio)
 */
function playToneWithCadence(toneDef, isContinuous = false) {
    initAudio();
    stopAllAudio(); // Limpiar canal

    const osc1 = audioCtx.createOscillator();
    const osc2 = audioCtx.createOscillator();
    osc1.frequency.value = toneDef.f1;
    osc2.frequency.value = toneDef.f2;

    const gainNode = audioCtx.createGain();
    gainNode.gain.value = 0.3; // Volumen inicial (Encendido)

    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    osc1.start();
    osc2.start();
    currentToneSource = { osc1, osc2, gainNode };

    // Si tiene cadencia, iniciar el bucle de interrupción
    if (toneDef.on !== null && toneDef.off !== null) {
        let isSounding = true;

        function toggleCadence() {
            if (!currentToneSource) return;
            isSounding = !isSounding;
            // Alternar volumen entre 0.3 (suena) y 0 (silencio)
            currentToneSource.gainNode.gain.setValueAtTime(isSounding ? 0.3 : 0, audioCtx.currentTime);
            // Programar el siguiente cambio
            cadenceTimer = setTimeout(toggleCadence, isSounding ? toneDef.on : toneDef.off);
        }

        // Iniciar el primer ciclo de silencio después del tiempo 'ON'
        cadenceTimer = setTimeout(toggleCadence, toneDef.on);
    } else if (!isContinuous) {
        // Para DTMF cortos (300ms)
        osc1.stop(audioCtx.currentTime + 0.3);
        osc2.stop(audioCtx.currentTime + 0.3);
    }
}

function stopAllAudio() {
    if (cadenceTimer) {
        clearTimeout(cadenceTimer);
        cadenceTimer = null;
    }
    if (currentToneSource) {
        try {
            currentToneSource.osc1.stop();
            currentToneSource.osc2.stop();
        } catch (e) { }
        currentToneSource = null;
    }
    if (msgAudio) {
        msgAudio.pause();
        msgAudio.currentTime = 0; // Regresar al inicio
        msgAudio = null;
    }
}
function playAudioMessage() {
    stopAllAudio(); // Nos aseguramos de apagar cualquier tono DTMF o de invitación

    // IMPORTANTE: Cambia 'mensaje.mp3' por el nombre exacto de tu archivo
    msgAudio = new Audio('/static/audio/noDisponible.mp3');
    msgAudio.play().catch(error => console.log("Error reproduciendo MP3:", error));
}
function playConversation() {
    stopAllAudio(); // Por seguridad, limpiamos cualquier tono previo

    // IMPORTANTE: Pon el nombre exacto de tu archivo de conversación
    msgAudio = new Audio('/static/audio/llamada.mp3');

    // Opcional: Si quieres que la plática se repita en bucle hasta que cuelguen
    // msgAudio.loop = true; 

    msgAudio.play().catch(error => console.log("Error reproduciendo conversación:", error));
}
/* --- UI ELEMENTS --- */
const statusMessageEl = document.getElementById('status-message');
const dialedDisplayEl = document.getElementById('dialed-display');
const btnHookAEl = document.getElementById('btn-hook-a');
const screenDisplayAEl = document.getElementById('screen-display-a');
const receiverAGraphicEl = document.getElementById('receiver-a-graphic');
const dtmfButtons = document.querySelectorAll('.btn-dtmf');
const panelAEl = document.querySelector('.panel-a');
const btnAgendaAEl = document.getElementById('btn-agenda-a');
const selectAgendaEl = document.getElementById('agenda-select');

const btnHookBEl = document.getElementById('btn-hook-b');
const btnColgarBEl = document.getElementById('btn-colgar-b');
const ringingIconBEl = document.getElementById('ringing-icon-b');
const btnApplyBEl = document.getElementById('btn-apply-b');
const bModeRadios = document.querySelectorAll('input[name="bMode"]');
const panelBEl = document.querySelector('.panel-b');

function updateUI(data) {
    const { state, number, message } = data;

    statusMessageEl.textContent = message;
    if (number !== undefined) {
        dialedDisplayEl.textContent = number || "---";
    }

    // Actualizar Panel A
    if (state === 0) { // IDLE
        btnHookAEl.textContent = "DESCOLGAR (A)";
        btnHookAEl.className = "btn btn-primary btn-full";
        screenDisplayAEl.textContent = "---";
        receiverAGraphicEl.classList.replace('receiver-off-hook', 'receiver-on-hook');
        panelAEl.className = "abonado-panel panel-a card";
        btnAgendaAEl.disabled = true;
        btnAgendaAEl.classList.add('disabled');
    } else if (state === 1) { // DESCOLGADO / LISTO PARA MARCAR
        btnHookAEl.textContent = "COLGAR (A)";
        btnHookAEl.className = "btn btn-danger btn-full";
        screenDisplayAEl.textContent = "MARCAR...";
        receiverAGraphicEl.classList.replace('receiver-on-hook', 'receiver-off-hook');
        btnAgendaAEl.disabled = false; // Activar agenda
        btnAgendaAEl.classList.remove('disabled');
    } else if (state === 2) { // MARCANDO
        btnAgendaAEl.disabled = true; // Desactivar agenda mientras marca manual
        btnAgendaAEl.classList.add('disabled');
    } else if (state === 4) { // ESPERA
        panelAEl.classList.add('calling-a');
    } else if (state === 6) { // B COLGÓ (A escucha desconexión)
        screenDisplayAEl.textContent = "B COLGÓ";
        panelAEl.className = "abonado-panel panel-a card busy-mode-a";
    } else if (state === 7) { // OCUPADO
        panelAEl.classList.add('busy-mode-a');
        screenDisplayAEl.textContent = "OCUPADO";
    }

    // Actualizar Panel B
    if (state === 0 || state === 1 || state === 2) {
        ringingIconBEl.classList.replace('ringing', 'idletone');
        btnHookBEl.disabled = true; btnHookBEl.classList.add('disabled');
        btnColgarBEl.disabled = true; btnColgarBEl.classList.add('disabled');
        panelBEl.className = "abonado-panel panel-b card";
    } else if (state === 4) { // LLAMADA ENTRANTE A "B"
        ringingIconBEl.classList.replace('idletone', 'ringing');
        btnHookBEl.disabled = false; btnHookBEl.classList.remove('disabled');
        // NUEVO: En estado 4, B puede RECHAZAR la llamada
        btnColgarBEl.disabled = false; btnColgarBEl.classList.remove('disabled');
        panelBEl.classList.add('calling-a');
    } else if (state === 5) { // CONECTADO
        ringingIconBEl.classList.replace('ringing', 'idletone');
        btnHookBEl.disabled = true; btnHookBEl.classList.add('disabled');
        btnColgarBEl.disabled = false; btnColgarBEl.classList.remove('disabled');
        panelBEl.className = "abonado-panel panel-b card connected";
        panelAEl.className = "abonado-panel panel-a card connected";
    } else if (state === 6) { // B YA COLGÓ, PERO A SIGUE EN LÍNEA
        ringingIconBEl.classList.replace('ringing', 'idletone');
        btnHookBEl.disabled = true; btnHookBEl.classList.add('disabled');
        btnColgarBEl.disabled = true; btnColgarBEl.classList.add('disabled');
        panelBEl.className = "abonado-panel panel-b card"; // B vuelve a la normalidad visual
    }
}

/* --- LISTENERS FRONTEND --- */
btnHookAEl.addEventListener('click', () => {
    initAudio();
    if (btnHookAEl.textContent.includes("DESCOLGAR")) {
        socket.emit('off_hook_a');
    } else {
        socket.emit('on_hook', { party: 'A' }); // AVISAMOS QUE CUELGA A
    }
});

btnAgendaAEl.addEventListener('click', () => {
    initAudio();
    const num = selectAgendaEl.value;
    if (num && !btnAgendaAEl.disabled) {
        socket.emit('dial_agenda_a', { number: num });
    } else if (!num) {
        alert("Selecciona un contacto de la agenda primero.");
    }
});

dtmfButtons.forEach(button => {
    button.addEventListener('click', () => {
        initAudio();
        socket.emit('digit_dialed_a', { digit: button.getAttribute('data-digit') });
    });
});

btnApplyBEl.addEventListener('click', () => {
    let selectedMode = Array.from(bModeRadios).find(r => r.checked).value;
    socket.emit('set_b_party_mode', { mode: selectedMode });
    btnApplyBEl.textContent = "Actualizado!";
    setTimeout(() => btnApplyBEl.textContent = "Cambiar Modo", 1000);
});

btnHookBEl.addEventListener('click', () => {
    if (!btnHookBEl.disabled) socket.emit('off_hook_b');
});

btnColgarBEl.addEventListener('click', () => {
    // Si la llamada está sonando o activa, B puede colgar/rechazar
    if (!btnColgarBEl.disabled) socket.emit('on_hook', { party: 'B' }); // AVISAMOS QUE CUELGA B
});

/* --- WEBSOCKET EVENTS --- */
socket.on('status_update', (data) => updateUI(data));

socket.on('call_event', (data) => {
    switch (data.event) {
        case 'play_dial_tone':
            playToneWithCadence(TONES.dial, true); // Continuo
            break;
        case 'play_dtmf':
            if (TONES.dtmf[data.digit]) {
                playToneWithCadence({ f1: TONES.dtmf[data.digit][0], f2: TONES.dtmf[data.digit][1], on: null, off: null });
            }
            break;
        case 'play_ringback':
            playToneWithCadence(TONES.ringback); // Usa la cadencia lenta
            break;
        case 'play_busy_tone':
            playToneWithCadence(TONES.busy); // Usa la cadencia media
            break;
        case 'play_congestion_tone':
            playToneWithCadence(TONES.congestion); // Usa la cadencia rápida
            break;
        case 'stop_all_audio':
            stopAllAudio();
            break;
        case 'play_msg_not_available':
            playAudioMessage();
            break;
        case 'play_conversation':
            playConversation();
            break;
    }
});