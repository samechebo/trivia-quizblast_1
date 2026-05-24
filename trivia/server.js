const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const questions = require('./data/questions');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const JWT_SECRET = 'trivia_secret_2024';
const QUESTION_TIME = 20;
const QUESTION_COUNT = 8;

// In-memory rooms (no need to persist rooms)
const rooms = {};

// ── Auth helpers ──
function generateToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '24h' });
}
function verifyToken(token) {
  try { return jwt.verify(token, JWT_SECRET); } catch { return null; }
}

// ── Room helpers ──
function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do { code = Array.from({length:6}, () => chars[Math.floor(Math.random()*chars.length)]).join(''); }
  while (rooms[code]);
  return code;
}

function buildQuestionPool(category) {
  let pool = [];
  if (category === 'all') {
    Object.values(questions).forEach(arr => pool.push(...arr));
  } else {
    pool = [...(questions[category] || questions.cultura_general)];
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, QUESTION_COUNT);
}

// ── REST: Auth ──
app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Datos incompletos' });
  if (db.getUserByUsername(username)) return res.status(409).json({ error: 'Usuario ya existe' });
  const hash = await bcrypt.hash(password, 10);
  const colors = ['#ff2f7b','#7b2fff','#2fffb0','#ffb02f','#2f8fff','#ff6b2f','#2fff6b'];
  const user = db.createUser({
    id: uuidv4(),
    username,
    passwordHash: hash,
    avatar: colors[Math.floor(Math.random() * colors.length)]
  });
  const token = generateToken(user);
  res.json({ token, user: { id: user.id, username: user.username, avatar: user.avatar, gamesPlayed: 0, totalScore: 0, wins: 0 } });
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const user = db.getUserByUsername(username);
  if (!user) return res.status(401).json({ error: 'Usuario no encontrado' });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Contraseña incorrecta' });
  const token = generateToken(user);
  res.json({ token, user: { id: user.id, username: user.username, avatar: user.avatar, gamesPlayed: user.games_played, totalScore: user.total_score, wins: user.wins } });
});

app.get('/api/me', (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  const decoded = verifyToken(token);
  if (!decoded) return res.status(401).json({ error: 'No autorizado' });
  const user = db.getUserById(decoded.id);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  res.json({ id: user.id, username: user.username, avatar: user.avatar, gamesPlayed: user.games_played, totalScore: user.total_score, wins: user.wins });
});

app.get('/api/leaderboard', (req, res) => {
  const board = db.getLeaderboard(10).map(u => ({
    username: u.username,
    avatar: u.avatar,
    totalScore: u.total_score,
    wins: u.wins,
    gamesPlayed: u.games_played
  }));
  res.json(board);
});

app.get('/api/history', (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  const decoded = verifyToken(token);
  if (!decoded) return res.status(401).json({ error: 'No autorizado' });
  const history = db.getUserHistory(decoded.id, 10);
  res.json(history);
});

// ── Socket.IO ──
io.on('connection', (socket) => {
  let currentUser = null;
  let currentRoom = null;

  socket.on('auth', (token) => {
    const decoded = verifyToken(token);
    if (decoded) {
      const user = db.getUserById(decoded.id);
      if (user) {
        currentUser = user;
        socket.emit('auth-ok', { id: user.id, username: user.username, avatar: user.avatar });
      }
    }
  });

  // ── ROOMS ──
  socket.on('create-room', ({ category }) => {
    if (!currentUser) return socket.emit('error', 'No autenticado');
    const code = generateCode();
    rooms[code] = {
      code, host: currentUser.id,
      category: category || 'all',
      players: [], status: 'lobby',
      chat: [], game: null
    };
    joinRoom(code);
    socket.emit('room-created', { code });
  });

  socket.on('join-room', ({ code }) => {
    if (!currentUser) return socket.emit('error', 'No autenticado');
    const room = rooms[code?.toUpperCase()];
    if (!room) return socket.emit('error', 'Sala no encontrada');
    if (room.status === 'playing') return socket.emit('error', 'Partida en curso');
    joinRoom(code.toUpperCase());
  });

  function joinRoom(code) {
    const room = rooms[code];
    if (!room) return;
    if (currentRoom && currentRoom !== code) leaveRoom(currentRoom);
    currentRoom = code;
    socket.join(code);
    const existing = room.players.find(p => p.userId === currentUser.id);
    if (!existing) {
      room.players.push({
        userId: currentUser.id, username: currentUser.username,
        avatar: currentUser.avatar, socketId: socket.id,
        score: 0, answered: false,
        powerups: { '50_50': 1, 'double': 1, 'time': 1 },
        streak: 0, isHost: room.host === currentUser.id
      });
    } else {
      existing.socketId = socket.id;
    }
    socket.emit('join-ok', {
      code, room: sanitizeRoom(room),
      isHost: room.host === currentUser.id,
      chat: room.chat.slice(-30)
    });
    io.to(code).emit('player-joined', { players: room.players, username: currentUser.username });
    socket.emit('your-id', socket.id);
  }

  socket.on('leave-room', () => { if (currentRoom) leaveRoom(currentRoom); });

  function leaveRoom(code) {
    const room = rooms[code];
    if (!room) return;
    socket.leave(code);
    room.players = room.players.filter(p => p.userId !== currentUser?.id);
    io.to(code).emit('player-left', { players: room.players, username: currentUser?.username });
    if (room.players.length === 0) {
      if (room.game?.timer) clearInterval(room.game.timer);
      delete rooms[code];
    } else if (room.host === currentUser?.id) {
      room.host = room.players[0].userId;
      room.players[0].isHost = true;
      io.to(code).emit('new-host', { userId: room.host, username: room.players[0].username });
    }
    currentRoom = null;
  }

  // ── START GAME ──
  socket.on('start-game', () => {
    const room = rooms[currentRoom];
    if (!room || room.host !== currentUser?.id || room.status === 'playing') return;
    room.status = 'playing';
    room.game = {
      questions: buildQuestionPool(room.category),
      currentQ: -1, scores: {}, timer: null
    };
    room.players.forEach(p => {
      p.score = 0; p.answered = false; p.streak = 0;
      p.powerups = { '50_50': 1, 'double': 1, 'time': 1 };
      room.game.scores[p.userId] = 0;
    });
    io.to(currentRoom).emit('game-starting', { countdown: 3 });
    setTimeout(() => nextQuestion(currentRoom), 3000);
  });

  function nextQuestion(code) {
    const room = rooms[code];
    if (!room || !room.game) return;
    room.game.currentQ++;
    if (room.game.currentQ >= room.game.questions.length) return endGame(code);
    const q = room.game.questions[room.game.currentQ];
    room.players.forEach(p => { p.answered = false; });
    io.to(code).emit('question', {
      idx: room.game.currentQ,
      total: room.game.questions.length,
      question: q.q, options: q.opts,
      points: q.pts, timeLimit: QUESTION_TIME
    });
    let timeLeft = QUESTION_TIME;
    room.game.timer = setInterval(() => {
      timeLeft--;
      io.to(code).emit('tick', { timeLeft });
      if (timeLeft <= 0) { clearInterval(room.game.timer); revealAnswer(code); }
    }, 1000);
  }

  function revealAnswer(code) {
    const room = rooms[code];
    if (!room || !room.game) return;
    const q = room.game.questions[room.game.currentQ];
    room.players.forEach(p => { if (!p.answered) p.streak = 0; });
    io.to(code).emit('reveal-answer', { correctIndex: q.ans, scoreboard: getScoreboard(room) });
    setTimeout(() => nextQuestion(code), 4000);
  }

  // ── ANSWER ──
  socket.on('answer', ({ answerIndex, usedPowerup }) => {
    const room = rooms[currentRoom];
    if (!room || room.status !== 'playing') return;
    const player = room.players.find(p => p.userId === currentUser.id);
    if (!player || player.answered) return;
    player.answered = true;
    const q = room.game.questions[room.game.currentQ];
    const correct = answerIndex === q.ans;
    if (correct) {
      player.streak++;
      let pts = q.pts;
      if (usedPowerup === 'double') pts *= 2;
      pts += Math.min(player.streak - 1, 3) * 20;
      player.score += pts;
      room.game.scores[player.userId] = player.score;
    } else {
      player.streak = 0;
    }
    socket.emit('answer-result', { correct, score: player.score, streak: player.streak });
    io.to(currentRoom).emit('scoreboard-update', getScoreboard(room));
    if (room.players.every(p => p.answered)) {
      clearInterval(room.game.timer);
      revealAnswer(currentRoom);
    }
  });

  // ── POWERUP ──
  socket.on('use-powerup', ({ type }) => {
    const room = rooms[currentRoom];
    if (!room || room.status !== 'playing') return;
    const player = room.players.find(p => p.userId === currentUser.id);
    if (!player || !player.powerups[type]) return;
    player.powerups[type]--;
    if (type === '50_50') {
      const q = room.game.questions[room.game.currentQ];
      const wrong = q.opts.map((_,i) => i).filter(i => i !== q.ans);
      const remove = wrong.sort(() => Math.random()-0.5).slice(0,2);
      socket.emit('powerup-5050', { removeIndices: remove });
    } else if (type === 'time') {
      socket.emit('powerup-time', { bonus: 5 });
    }
  });

  // ── CHAT ──
  socket.on('chat-message', ({ text }) => {
    if (!currentUser || !currentRoom) return;
    const msg = { id: uuidv4(), userId: currentUser.id, username: currentUser.username, avatar: currentUser.avatar, text: text.slice(0,200), timestamp: Date.now() };
    const room = rooms[currentRoom];
    if (room) {
      room.chat.push(msg);
      if (room.chat.length > 100) room.chat.shift();
      io.to(currentRoom).emit('chat-message', msg);
    }
  });

  // ── CATEGORY ──
  socket.on('change-category', ({ category }) => {
    const room = rooms[currentRoom];
    if (!room || room.host !== currentUser?.id) return;
    room.category = category;
    io.to(currentRoom).emit('category-changed', { category });
  });

  // ── DISCONNECT ──
  socket.on('disconnect', () => { if (currentRoom) leaveRoom(currentRoom); });

  // ── HELPERS ──
  function endGame(code) {
    const room = rooms[code];
    if (!room) return;
    room.status = 'finished';
    const scoreboard = getScoreboard(room);
    const winner = scoreboard[0];

    // ✅ Persist to SQLite
    const gameId = uuidv4();
    db.saveGameHistory({
      id: gameId,
      roomCode: code,
      category: room.category,
      winnerUsername: winner?.username || null,
      players: room.players.map(p => ({ userId: p.userId, username: p.username, score: p.score }))
    });

    // ✅ Update user stats in SQLite
    room.players.forEach(p => {
      db.updateUserStats(p.userId, {
        scoreGained: p.score,
        won: winner && p.userId === winner.userId
      });
    });

    io.to(code).emit('game-over', { scoreboard, winner, category: room.category });
    setTimeout(() => {
      if (rooms[code]) {
        rooms[code].status = 'lobby';
        rooms[code].game = null;
        room.players.forEach(p => { p.score = 0; p.answered = false; p.streak = 0; });
        io.to(code).emit('back-to-lobby', { players: room.players });
      }
    }, 15000);
  }

  function getScoreboard(room) {
    return room.players
      .map(p => ({ userId: p.userId, username: p.username, avatar: p.avatar, score: p.score, streak: p.streak }))
      .sort((a, b) => b.score - a.score);
  }

  function sanitizeRoom(room) {
    return { code: room.code, category: room.category, status: room.status, players: room.players, host: room.host };
  }
});

const PORT = 3001;

// ✅ Init DB first, then start server
db.initDB().then(() => {
  server.listen(PORT, () => console.log(`🎮 Trivia server → http://localhost:${PORT}\n💾 SQLite activo → trivia.db`));
});
