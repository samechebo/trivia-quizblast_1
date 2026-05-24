# 🎮 QUIZBLAST — Trivia Multiplayer en Tiempo Real

## Instalación y uso

```bash
npm install
node server.js
# Abrir: http://localhost:3001
```

---

## ✅ Funcionalidades implementadas

### Obligatorias

| # | Feature | Detalle |
|---|---------|---------|
| 1 | **Sistema de salas** | Crear sala con código único de 6 letras, unirse por código, ver jugadores conectados, botón iniciar (solo host) |
| 2 | **Juego en tiempo real** | Preguntas sincronizadas, temporizador circular de 20s, respuestas en vivo, cambio automático de preguntas, scoreboard en tiempo real |
| 3 | **WebSockets** | Sincroniza jugadores, respuestas, puntajes, estado del juego, chat, powerups |
| 4 | **Preguntas** | 60 preguntas en 6 categorías (10 por categoría), creadas manualmente en `data/questions.js` |
| 5 | **Ranking** | Leaderboard en vivo durante la partida, ganador final con confetti, puntaje acumulado global |

### Extras implementados (6 de 7)

| Extra | Detalle |
|-------|---------|
| ✅ **Login / JWT** | Registro, login, tokens JWT de 24h, auto-login con `localStorage` |
| ✅ **Sonidos** | Web Audio API: click, respuesta correcta/incorrecta, powerup, victoria, fin de juego |
| ✅ **Chat en sala** | Chat en tiempo real en el lobby de sala, historial de 100 mensajes |
| ✅ **Power-ups** | 3 por partida: 50/50, Doble Puntos (x2), +5 Segundos |
| ✅ **Historial de partidas** | Guardado en memoria por sala, consultable vía `/api/history` con JWT |
| ✅ **Preguntas aleatorias** | Pool mezclado aleatoriamente en cada partida (8 de hasta 60 preguntas) |

---

## 📁 Estructura

```
trivia/
├── server.js          ← Servidor Express + Socket.io + JWT
├── data/
│   └── questions.js   ← 60 preguntas en 6 categorías
├── public/
│   └── index.html     ← Frontend completo (SPA)
└── package.json
```

---

## 🌐 API REST

| Método | Endpoint | Auth | Descripción |
|--------|----------|------|-------------|
| POST | `/api/register` | No | Registro de usuario |
| POST | `/api/login` | No | Login, devuelve JWT |
| GET | `/api/me` | JWT | Datos del usuario actual |
| GET | `/api/leaderboard` | No | Top 10 jugadores globales |
| GET | `/api/history` | JWT | Historial de partidas del usuario |

---

## 🔌 Eventos WebSocket

### Cliente → Servidor
| Evento | Payload | Descripción |
|--------|---------|-------------|
| `auth` | token | Autenticar socket |
| `create-room` | { category } | Crear sala |
| `join-room` | { code } | Unirse a sala |
| `leave-room` | — | Salir de sala |
| `start-game` | — | Iniciar partida (solo host) |
| `answer` | { answerIndex, usedPowerup } | Enviar respuesta |
| `use-powerup` | { type } | Activar powerup |
| `chat-message` | { text } | Mensaje de chat |
| `change-category` | { category } | Cambiar categoría (solo host) |

### Servidor → Cliente
| Evento | Descripción |
|--------|-------------|
| `room-created` | Sala creada con código |
| `join-ok` | Unión exitosa con estado completo |
| `player-joined/left` | Actualización de jugadores |
| `game-starting` | Cuenta regresiva inicio |
| `question` | Nueva pregunta (sin respuesta) |
| `tick` | Tick del temporizador |
| `reveal-answer` | Revelar respuesta correcta |
| `answer-result` | Resultado personal |
| `scoreboard-update` | Actualización de puntajes |
| `game-over` | Fin de partida con ganador |

---

## 🏆 Sistema de puntaje

- Puntaje base por pregunta: 100–200 pts
- Bonus por racha: +20 pts por cada respuesta consecutiva (máx +60)
- Powerup Doble: duplica los puntos de esa respuesta
- Las primeras 3 posiciones se muestran con 🥇🥈🥉

---

## 🧪 Cómo probar multijugador

1. Abre `http://localhost:3001` en una pestaña — regístrate como `player1`
2. Abre otra pestaña en modo incógnito — regístrate como `player2`  
3. En player1: **Crear Sala** → copia el código
4. En player2: pega el código en **Unirse a Sala**
5. En player1: clic en **🚀 Iniciar Juego**
6. ¡Compiten en tiempo real!
