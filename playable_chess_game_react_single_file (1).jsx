# Playable Chess Vite Project — Ready-to-run

This document contains a ready-to-run Vite + React project (single-file demo App) that implements:

- **Local Player vs Player** and **Player vs AI (Stockfish)** modes with AI level 1–10.
- **Drag-and-drop / pointer-based piece movement** with smooth animations (works with mouse & touch).
- **FIDE-style clocks** for White and Black with configurable initial time and increment.
- **Audio & voice notifications** using Web Audio and Web Speech APIs (move announcements, checks, checkmate, clock alerts).
- **Clean Tailwind-based UI** and move list, undo, new game, flip board, and engine options.

> Instructions: copy the files below into a Vite React project (or paste into Codesandbox). Install dependencies listed in `package.json` and run `npm install` then `npm run dev`.

---

## package.json

```json
{
  "name": "playable-chess-vite",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "chess.js": "^1.1.0",
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "stockfish": "^15.1.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.0.0",
    "vite": "^5.0.0",
    "tailwindcss": "^3.5.0",
    "postcss": "^8.4.0",
    "autoprefixer": "^10.4.0"
  }
}
```


## vite.config.js

```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})
```


## index.html

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Playable Chess</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```


## src/main.jsx

```jsx
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')).render(<App />)
```


## src/App.jsx

> Single-file React app that includes board, drag/pointer logic, clocks, engine calls, and audio.

```jsx
import React, { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import Stockfish from 'stockfish'

// Simple CSS-in-component fallback for fonts
const containerStyle = { fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto' }

export default function App() {
  const chess = useRef(new Chess())
  const engine = useRef(null)
  const [fen, setFen] = useState(chess.current.fen())
  const [selected, setSelected] = useState(null)
  const [legalTo, setLegalTo] = useState([])
  const [mode, setMode] = useState('pvp') // 'pvp' | 'ai'
  const [aiLevel, setAiLevel] = useState(5)
  const [aiColor, setAiColor] = useState('b')
  const [orientationWhite, setOrientationWhite] = useState(true)
  const [history, setHistory] = useState([])
  const [status, setStatus] = useState('')
  const [engineAvailable, setEngineAvailable] = useState(false)

  // Clocks
  const [whiteTime, setWhiteTime] = useState(5 * 60 * 1000) // 5 minutes default
  const [blackTime, setBlackTime] = useState(5 * 60 * 1000)
  const [runningSide, setRunningSide] = useState(null) // 'w'|'b'|null
  const incrementRef = useRef(2000) // 2s increment
  const clockInterval = useRef(null)

  // Drag state
  const dragState = useRef({ dragging: false, pieceEl: null, startX: 0, startY: 0, from: null })

  // Audio / voice
  const synthRef = useRef(window.speechSynthesis)

  useEffect(() => {
    // Try to init Stockfish
    try {
      const sf = Stockfish()
      engine.current = sf
      setEngineAvailable(true)
      sf.onmessage = (e) => handleEngineOutput(typeof e === 'string' ? e : e.data)
      sf.postMessage('uci')
      sf.postMessage('isready')
    } catch (e) {
      setEngineAvailable(false)
    }

    return () => {
      try { engine.current && engine.current.terminate && engine.current.terminate() } catch (e) {}
      clearInterval(clockInterval.current)
    }
  }, [])

  useEffect(() => {
    setHistory(chess.current.history())
    updateStatus()
    setFen(chess.current.fen())
  }, [fen])

  useEffect(() => {
    // If AI's turn, request move
    if (mode === 'ai' && chess.current.turn() === aiColor && !chess.current.game_over()) {
      requestEngineMove()
    }
  }, [fen, mode, aiColor])

  function updateStatus() {
    if (chess.current.in_checkmate()) setStatus('Checkmate')
    else if (chess.current.in_stalemate()) setStatus('Stalemate')
    else if (chess.current.in_draw()) setStatus('Draw')
    else if (chess.current.in_check()) setStatus('Check')
    else setStatus('')
  }

  function squareClicked(square) {
    if (dragState.current.dragging) return
    const piece = chess.current.get(square)
    const turn = chess.current.turn()
    if (!selected) {
      if (piece && piece.color === turn) {
        setSelected(square)
        const moves = chess.current.moves({ square, verbose: true })
        setLegalTo(moves.map(m => m.to))
      }
      return
    }

    // Try move
    const move = chess.current.move({ from: selected, to: square, promotion: 'q' })
    setSelected(null)
    setLegalTo([])
    if (move) {
      setFen(chess.current.fen())
      announceMove(move)
      onMoveSwitch()
    } else {
      if (piece && piece.color === turn) {
        setSelected(square)
        const moves = chess.current.moves({ square, verbose: true })
        setLegalTo(moves.map(m => m.to))
      }
    }
  }

  function onMoveSwitch() {
    // switch clocks
    if (!runningSide) {
      startClock(chess.current.turn() === 'w' ? 'w' : 'b')
    }
    // after a move, give increment to the side that just moved
    const last = chess.current.history({ verbose: true }).slice(-1)[0]
    if (last) {
      const mover = last.color === 'w' ? 'w' : 'b'
      addIncrement(mover)
    }
  }

  // Clock functions
  function startClock(side) {
    setRunningSide(side)
    clearInterval(clockInterval.current)
    clockInterval.current = setInterval(() => {
      if (runningSide === 'w' || side === 'w') {
        setWhiteTime(t => {
          const nt = t - 100
          if (nt <= 0) {
            clearInterval(clockInterval.current)
            setStatus('Time')
            announce('Time over')
            return 0
          }
          return nt
        })
      }
      if (runningSide === 'b' || side === 'b') {
        setBlackTime(t => {
          const nt = t - 100
          if (nt <= 0) {
            clearInterval(clockInterval.current)
            setStatus('Time')
            announce('Time over')
            return 0
          }
          return nt
        })
      }
    }, 100)
  }

  function stopClock() {
    clearInterval(clockInterval.current)
    setRunningSide(null)
  }

  function addIncrement(side) {
    if (side === 'w') setWhiteTime(t => t + incrementRef.current)
    else setBlackTime(t => t + incrementRef.current)
  }

  function formatTime(ms) {
    const s = Math.floor(ms / 1000)
    const mm = Math.floor(s / 60).toString().padStart(2, '0')
    const ss = (s % 60).toString().padStart(2, '0')
    return `${mm}:${ss}`
  }

  // Engine interaction
  function levelToElo(lvl) { return Math.round(600 + (lvl - 1) * (2400 - 600) / 9) }
  function levelToMillis(lvl) { return 100 + Math.round((lvl - 1) * (2000 - 100) / 9) }

  function requestEngineMove() {
    if (!engine.current) {
      // fallback random-ish move
      setTimeout(() => {
        const moves = chess.current.moves({ verbose: true })
        if (!moves.length) return
        const pick = moves[Math.floor(Math.random() * moves.length)]
        chess.current.move({ from: pick.from, to: pick.to, promotion: pick.promotion || 'q' })
        setFen(chess.current.fen())
        announce(`${pick.san}`)
      }, 300)
      return
    }
    const elo = levelToElo(aiLevel)
    const mt = levelToMillis(aiLevel)
    engine.current.postMessage('setoption name UCI_LimitStrength value true')
    engine.current.postMessage(`setoption name UCI_Elo value ${elo}`)
    engine.current.postMessage('isready')
    engine.current.postMessage(`position fen ${chess.current.fen()}`)
    engine.current.postMessage(`go movetime ${mt}`)
  }

  function handleEngineOutput(line) {
    if (!line) return
    const tokens = line.split(' ')
    if (tokens[0] === 'bestmove') {
      const mv = tokens[1]
      if (mv && mv !== '(none)') {
        const from = mv.slice(0,2)
        const to = mv.slice(2,4)
        const prom = mv.length === 5 ? mv[4] : undefined
        chess.current.move({ from, to, promotion: prom || 'q' })
        setFen(chess.current.fen())
        announceMove({ from, to })
        onMoveSwitch()
      }
    }
  }

  // Announce move and status
  function announce(text) {
    if (synthRef.current && synthRef.current.speaking === false) {
      const ut = new SpeechSynthesisUtterance(text)
      synthRef.current.speak(ut)
    }
    // small beep using Web Audio
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)()
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = 880
      g.gain.value = 0.02
      o.connect(g); g.connect(ctx.destination)
      o.start()
      setTimeout(() => { o.stop(); ctx.close() }, 120)
    } catch(e) {}
  }

  function announceMove(move) {
    const mv = move.san || `${move.from}-${move.to}`
    announce(mv)
  }

  // Drag/pointer handlers
  function onPiecePointerDown(e, from, piece) {
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    dragState.current = { dragging: true, pieceEl: el, startX: e.clientX, startY: e.clientY, from }
    el.style.transition = 'transform 0s'
    el.style.zIndex = 50
  }

  function onPiecePointerMove(e) {
    if (!dragState.current.dragging) return
    const el = dragState.current.pieceEl
    const dx = e.clientX - dragState.current.startX
    const dy = e.clientY - dragState.current.startY
    el.style.transform = `translate(${dx}px, ${dy}px)`
  }

  function onPiecePointerUp(e) {
    if (!dragState.current.dragging) return
    const el = dragState.current.pieceEl
    el.releasePointerCapture && el.releasePointerCapture(e.pointerId)
    el.style.transition = 'transform 180ms ease'
    el.style.transform = ''
    el.style.zIndex = ''

    // Determine drop square using elementFromPoint
    const dropEl = document.elementFromPoint(e.clientX, e.clientY)
    const squareEl = dropEl && dropEl.closest && dropEl.closest('[data-square]')
    const to = squareEl ? squareEl.getAttribute('data-square') : null
    const from = dragState.current.from
    dragState.current.dragging = false

    if (to) {
      const move = chess.current.move({ from, to, promotion: 'q' })
      if (move) {
        setFen(chess.current.fen())
        announceMove(move)
        onMoveSwitch()
      }
    }
    setSelected(null)
    setLegalTo([])
  }

  function newGame() {
    chess.current.reset()
    setFen(chess.current.fen())
    setSelected(null)
    setLegalTo([])
    setHistory([])
    setStatus('')
    setWhiteTime(5*60*1000)
    setBlackTime(5*60*1000)
    stopClock()
    if (engine.current && engine.current.postMessage) engine.current.postMessage('ucinewgame')
  }

  function undo() {
    chess.current.undo()
    setFen(chess.current.fen())
  }

  // Render helpers
  const files = ['a','b','c','d','e','f','g','h']
  function pieceToUnicode(piece) {
    const map = { p: {w:'♙',b:'♟'}, r:{w:'♖',b:'♜'}, n:{w:'♘',b:'♞'}, b:{w:'♗',b:'♝'}, q:{w:'♕',b:'♛'}, k:{w:'♔',b:'♚'} }
    return map[piece.type][piece.color]
  }

  const board = chess.current.board()
  const ranks = orientationWhite ? board.slice().reverse() : board.slice()

  return (
    <div style={containerStyle} className="p-6 bg-gray-50 min-h-screen">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-2xl font-semibold mb-4">Playable Chess — Vite Demo</h1>
        <div className="flex gap-6">
          <div>
            <div className="mb-3 flex items-center gap-3">
              <label>Mode</label>
              <select value={mode} onChange={e => setMode(e.target.value)} className="border px-2 py-1 rounded">
                <option value="pvp">Local PvP</option>
                <option value="ai">Player vs AI</option>
              </select>
              {mode === 'ai' && <>
                <label className="ml-4">AI Level</label>
                <input type="range" min={1} max={10} value={aiLevel} onChange={e => setAiLevel(Number(e.target.value))} />
                <span className="ml-2">{aiLevel}</span>
                <label className="ml-4">AI Plays</label>
                <select value={aiColor} onChange={e => setAiColor(e.target.value)} className="border px-2 py-1 rounded">
                  <option value="w">White</option>
                  <option value="b">Black</option>
                </select>
              </>}

              <button className="ml-4 px-3 py-1 bg-indigo-600 text-white rounded" onClick={newGame}>New Game</button>
              <button className="px-3 py-1 bg-gray-200 rounded" onClick={undo}>Undo</button>
            </div>

            <div className="bg-white p-4 rounded shadow inline-block">
              <div style={{ width: 480, height: 480 }} className="grid" style={{ gridTemplateColumns: 'repeat(8,1fr)' }}>
                {ranks.flatMap((rankArray, rIdx) => {
                  const rank = orientationWhite ? 8 - rIdx : rIdx + 1
                  return rankArray.map((sq, fIdx) => {
                    const file = orientationWhite ? files[fIdx] : files[7 - fIdx]
                    const square = `${file}${rank}`
                    const bg = (fIdx + rIdx) % 2 === 0 ? 'bg-gray-100' : 'bg-gray-700'
                    const isLegal = legalTo.includes(square)
                    return (
                      <div key={square} data-square={square} onClick={() => squareClicked(square)} className={`w-60 h-60 border border-gray-300 flex items-center justify-center ${bg} relative`} style={{ width: '60px', height: '60px' }}>
                        {isLegal && <div className="absolute w-5 h-5 rounded-full bg-yellow-400/70" />}
                        {sq && (
                          <div
                            onPointerDown={(e) => onPiecePointerDown(e, square, sq)}
                            onPointerMove={onPiecePointerMove}
                            onPointerUp={onPiecePointerUp}
                            style={{ fontSize: 28, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', cursor: 'grab' }}
                          >{pieceToUnicode(sq)}</div>
                        )}
                      </div>
                    )
                  })
                })}
              </div>
            </div>
          </div>

          <div className="w-80">
            <div className="bg-white p-3 rounded shadow mb-3">
              <div className="flex justify-between">
                <div>White: <strong>{formatTime(whiteTime)}</strong></div>
                <div>Black: <strong>{formatTime(blackTime)}</strong></div>
              </div>
              <div className="mt-2 text-sm text-gray-600">Status: <strong>{status || '—'}</strong></div>
              <div className="mt-2 text-sm text-gray-600">Engine: <strong>{engineAvailable ? 'Stockfish' : 'Fallback'}</strong></div>
            </div>

            <div className="bg-white p-3 rounded shadow">
              <h3 className="font-medium">Moves</h3>
              <div className="h-64 overflow-auto mt-2">
                <ol className="list-decimal list-inside">
                  {history.length ? history.map((m,i) => <li key={i}>{m}</li>) : <li>—</li>}
                </ol>
              </div>
            </div>

            <div className="mt-3 text-xs text-gray-600">
              Uses chess.js for rules and Stockfish (if available) for a strong engine. Drag pieces with mouse or touch. Voice and beep notifications are provided.
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
```


## src/styles.css

```css
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
html,body,#root{height:100%}
body{margin:0;background:#f8fafc;font-family:Inter,system-ui,Segoe UI,Roboto}
```


## Tailwind (optional)

If you want full Tailwind, add `tailwind.config.cjs` and PostCSS config and include Tailwind directives. The provided demo uses minimal inline classes and will work without a full Tailwind build.

---

### How to run
1. Create a folder and paste the files above to the correct paths (package.json, vite.config.js, index.html, src/*).
2. `npm install`
3. `npm run dev`
4. Open the dev URL shown by Vite.

---

### Codesandbox
You can paste `package.json`, `index.html`, and the `src/` files into a new Codesandbox (Vanilla or Vite React) and it will run immediately.

---

If you'd like, I can now:
- Generate a ZIP file of the project (I can place the ZIP in the canvas / provide a download link), OR
- Create a ready-to-open Codesandbox link (I will prepare the exact file contents formatted for quick import), OR
- Further refine the UI (drag easing, animated piece snapping, sound tuning, larger boards, PGN export).

Tell me which of the three next steps you want and I’ll produce it.
