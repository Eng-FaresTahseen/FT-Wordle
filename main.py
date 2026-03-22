from flask import Flask, jsonify, request, send_from_directory
import json
import math
import random
import uuid
from collections import defaultdict
import os

app = Flask(__name__)


BASE_DIR = os.path.dirname(os.path.abspath(__file__))

with open(os.path.join(BASE_DIR, "dictionary_5_letter.json")) as f:
    all_words = [w.lower() for w in json.load(f)]

with open(os.path.join(BASE_DIR, "targets_5_letter.json")) as f:
    target_words = [w.lower() for w in json.load(f)]


sessions = {}



def get_pattern(guess, actual_word):
    
    result = [0, 0, 0, 0, 0]
    answer_chars = list(actual_word)
    guess_chars  = list(guess)

    for i in range(5):
        if answer_chars[i] == guess_chars[i]:
            result[i] = 2
            answer_chars[i] = None
            guess_chars[i]  = None

    for i in range(5):
        if guess_chars[i] is not None and guess_chars[i] in answer_chars:
            result[i] = 1
            index = answer_chars.index(guess_chars[i])
            answer_chars[index] = None

    return result


def calculate_entropy(guess, possible):
    counts = defaultdict(int)
    for word in possible:
        pattern = tuple(get_pattern(guess, word))
        counts[pattern] += 1
    total = len(possible)
    entropy = 0.0
    for count in counts.values():
        p = count / total
        entropy -= p * math.log2(p)
    return entropy


def get_top5_guesses(possible):
    if len(possible) == 0:
        return []
    if len(possible) == 1:
        return [{"word": possible[0], "entropy": 0.0}]

   
    candidates = possible if len(possible) <= 200 else possible[:200]

    scored = [(word, calculate_entropy(word, possible)) for word in candidates]
    scored.sort(key=lambda x: (-x[1], x[0]))
    return [{"word": w, "entropy": round(e, 4)} for w, e in scored[:5]]


def filter_possible(possible, guess, pattern):
    return [w for w in possible if get_pattern(guess, w) == pattern]



@app.route("/")
def index():
    return send_from_directory(BASE_DIR, "index.html")


@app.route("/<path:filename>")
def static_files(filename):
    return send_from_directory(BASE_DIR, filename)


@app.route("/api/new-game", methods=["POST"])
def new_game():
    
    session_id = str(uuid.uuid4())
    target = random.choice(target_words)
    sessions[session_id] = {
        "target":    target,
        "guesses":   [],
        "game_over": False,
        "won":       False,
    }
    return jsonify({"session_id": session_id})


@app.route("/api/guess", methods=["POST"])
def guess():
    
    data       = request.get_json()
    session_id = data.get("session_id", "")
    guess_word = data.get("guess", "").lower().strip()

    if session_id not in sessions:
        return jsonify({"error": "Invalid session"}), 400

    session = sessions[session_id]

    if session["game_over"]:
        return jsonify({"error": "Game is already over"}), 400

    if len(guess_word) != 5:
        return jsonify({"error": "Word must be 5 letters"}), 400

    if guess_word not in all_words and guess_word not in target_words:
        return jsonify({"error": "Not in word list"}), 400

    pattern = get_pattern(guess_word, session["target"])
    session["guesses"].append(guess_word)

    won       = all(p == 2 for p in pattern)
    game_over = won or len(session["guesses"]) >= 6

    session["game_over"] = game_over
    session["won"]       = won

    response = {
        "pattern":     pattern,
        "guess":       guess_word,
        "game_over":   game_over,
        "won":         won,
        "guess_count": len(session["guesses"]),
    }

    if game_over:
        response["target"] = session["target"]

    return jsonify(response)


@app.route("/api/solver/top5", methods=["POST"])
def solver_top5():
    """
    Body: { "possible": [word, ...] }  (omit to use full target list)
    Returns: { suggestions, remaining, total_entropy }
    """
    data     = request.get_json()
    possible = [w.lower() for w in data.get("possible", target_words)]

    total_entropy = round(math.log2(len(possible)), 2) if len(possible) > 1 else 0.0
    suggestions   = get_top5_guesses(possible)

    return jsonify({
        "suggestions":   suggestions,
        "remaining":     len(possible),
        "total_entropy": total_entropy,
    })


@app.route("/api/solver/filter", methods=["POST"])
def solver_filter():
    """
    Body: { "possible": [...], "guess": str, "pattern": [int,int,int,int,int] }
    Returns: { "possible": [...] }
    """
    data     = request.get_json()
    possible = [w.lower() for w in data.get("possible", [])]
    guess    = data.get("guess", "").lower()
    pattern  = data.get("pattern", [])

    new_possible = filter_possible(possible, guess, pattern)
    return jsonify({"possible": new_possible})



if __name__ == "__main__":
    import webbrowser, threading, time

    def open_browser():
        time.sleep(1.0)
        webbrowser.open("http://localhost:5000")

    print("=" * 48)
    print("  FT Wordle — Python Backend (Flask)")
    print("=" * 48)
    print(f"  Word list loaded: {len(target_words)} targets, {len(all_words)} valid words")
    print(f"  URL:  http://localhost:5000")
    print(f"  Stop: Ctrl+C")
    print("=" * 48)

    threading.Thread(target=open_browser, daemon=True).start()
    app.run(debug=False, port=5000)
