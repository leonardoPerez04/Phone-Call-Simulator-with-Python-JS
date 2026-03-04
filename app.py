from flask import Flask, render_template
from flask_socketio import SocketIO, emit
import time

app = Flask(__name__)
app.config['SECRET_KEY'] = 'secreto_telefonia_p5'
# CORS permitido para evitar bloqueos
socketio = SocketIO(app, cors_allowed_origins="*")

# --- DEFINICIÓN DE ESTADOS ---
# 0: IDLE (Libre)
# 1: A_DESCOLGADO (Invitación a marcar)
# 2: A_MARCANDO
# 3: PROCESANDO
# 4: TIMBRANDO (A escucha ringback con cadencia, B timbra)
# 5: CONECTADO (Conversación)
# 6: B_COLGO_PRIMERO (B está libre, A escucha tono rápido de desconexión/congestión)
# 7: OCUPADO (A escucha tono de ocupado con cadencia)
# 8: NO_DISPONIBLE (A escucha mensaje)

class CallManager:
    def __init__(self):
        self.reset_state()

    def reset_state(self):
        self.current_state = 0
        self.dialed_number = ""
        self.b_party_mode = "answer"
        print(f"[Sistema] Líneas reiniciadas (IDLE)")

    def get_status_message(self):
        messages = {
            0: "Línea libre. Abonado A esperando.",
            1: "Tono de invitación continuo (Abonado A).",
            2: f"Marcando... ({self.dialed_number})",
            3: "Enrutando llamada por la central...",
            4: "Llamando... (Ringback pausado en A). B timbrando.",
            5: "Llamada ESTABLECIDA. Conversación en curso.",
            6: "El Abonado B colgó. A escucha tono de desconexión.",
            7: "Línea ocupada. A escucha tono ocupado (cadencia rápida).",
            8: "Número no disponible. A escucha mensaje."
        }
        return messages.get(self.current_state, "Desconocido")

call_manager = CallManager()

@app.route('/')
def index():
    return render_template('index.html')

@socketio.on('connect')
def handle_connect():
    emit('status_update', {'state': call_manager.current_state, 'number': call_manager.dialed_number, 'message': call_manager.get_status_message()})

@socketio.on('off_hook_a')
def handle_off_hook_a():
    if call_manager.current_state == 0:
        call_manager.current_state = 1
        call_manager.dialed_number = ""
        emit('call_event', {'event': 'play_dial_tone'}, broadcast=True)
        broadcast_status()

@socketio.on('digit_dialed_a')
def handle_digit_a(data):
    digit = data.get('digit')
    if call_manager.current_state in [1, 2]:
        if call_manager.current_state == 1:
            call_manager.current_state = 2
            emit('call_event', {'event': 'stop_all_audio'}, broadcast=True)
        
        if len(call_manager.dialed_number) < 10:
            call_manager.dialed_number += str(digit)
            emit('call_event', {'event': 'play_dtmf', 'digit': digit}, broadcast=True)
            broadcast_status()

        if len(call_manager.dialed_number) == 10:
            process_call_setup()

# NUEVO: Marcación rápida por agenda
@socketio.on('dial_agenda_a')
def handle_agenda(data):
    number = data.get('number')
    if call_manager.current_state in [1, 2]:
        call_manager.current_state = 2
        emit('call_event', {'event': 'stop_all_audio'}, broadcast=True)
        call_manager.dialed_number = number
        broadcast_status()
        process_call_setup()

def process_call_setup():
    call_manager.current_state = 3
    broadcast_status()
    socketio.sleep(1) # Simula retraso de red
    evaluate_b_status()

def evaluate_b_status():
    if call_manager.b_party_mode == "answer":
        call_manager.current_state = 4
        emit('call_event', {'event': 'play_ringback'}, broadcast=True)
    elif call_manager.b_party_mode == "busy":
        call_manager.current_state = 7
        emit('call_event', {'event': 'play_busy_tone'}, broadcast=True)
    elif call_manager.b_party_mode == "not_avail":
        call_manager.current_state = 8
        emit('call_event', {'event': 'play_msg_not_available'}, broadcast=True)
    broadcast_status()

# NUEVO: Cambio dinámico de estado en plena llamada
@socketio.on('set_b_party_mode')
def handle_b_mode(data):
    call_manager.b_party_mode = data.get('mode')
    print(f"[Abonado B] Modo cambiado a: {call_manager.b_party_mode}")
    # Si A estaba escuchando tono de ocupado o no disponible y B se desocupa:
    if call_manager.current_state in [7, 8] and call_manager.b_party_mode == "answer":
        emit('call_event', {'event': 'stop_all_audio'}, broadcast=True)
        evaluate_b_status() # Transiciona a Timbrado (4) automáticamente

@socketio.on('off_hook_b')
def handle_off_hook_b():
    if call_manager.current_state == 4:
        call_manager.current_state = 5
        emit('call_event', {'event': 'stop_all_audio'}, broadcast=True)
        # NUEVO: Mandamos la señal para iniciar el audio de la conversación
        emit('call_event', {'event': 'play_conversation'}, broadcast=True)
        broadcast_status()

# NUEVO: Identifica QUIÉN cuelga para aplicar lógicas diferentes
@socketio.on('on_hook')
def handle_on_hook(data):
    party = data.get('party') # 'A' o 'B'
    
    if party == 'A':
        # Si A cuelga, SIEMPRE se libera la línea para ambos (vuelve a 0)
        print("[Sistema] Abonado A colgó. Liberando todo.")
        emit('call_event', {'event': 'stop_all_audio'}, broadcast=True)
        call_manager.reset_state()
        broadcast_status()
        
    elif party == 'B':
        print("[Sistema] Abonado B colgó.")
        if call_manager.current_state == 5: # B cuelga en plena llamada
            call_manager.current_state = 6 # B liberado, A escucha congestión
            emit('call_event', {'event': 'play_congestion_tone'}, broadcast=True)
            broadcast_status()
        elif call_manager.current_state == 4: # B RECHAZA la llamada entrante
            call_manager.current_state = 7 # A escucha tono de ocupado
            emit('call_event', {'event': 'stop_all_audio'}, broadcast=True)
            emit('call_event', {'event': 'play_busy_tone'}, broadcast=True)
            broadcast_status()

def broadcast_status():
    emit('status_update', {
        'state': call_manager.current_state,
        'number': call_manager.dialed_number,
        'message': call_manager.get_status_message()
    }, broadcast=True)

if __name__ == '__main__':
    print("Iniciando Simulador con Cadencias y Liberación Asimétrica...")
    socketio.run(app, debug=True)