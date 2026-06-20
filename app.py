"""
app.py
------
This is the MAIN file of our backend. It does several things:

1. Creates the Flask web application.
2. Connects the SQLite database to the app.
3. Serves the frontend page (index.html).
4. Defines the API routes (URLs the frontend talks to using fetch()):
       POST   /problems       -> log a new problem
       GET    /problems       -> get all problems
       DELETE /problems/<id>  -> delete one problem
       GET    /stats          -> get dashboard statistics

The frontend (HTML/CSS/JS) calls these routes to read and write data.
"""

import os
from datetime import datetime, timedelta

from flask import Flask, request, jsonify, render_template
from flask_cors import CORS

from database import db
from models import Problem


# -----------------------------------------------------------------------------
# 1. CREATE AND CONFIGURE THE FLASK APP
# -----------------------------------------------------------------------------

# Flask needs to know where templates (HTML) and static files (CSS/JS) live.
# By default it looks in folders named "templates" and "static", which matches
# our project structure, so we don't have to configure paths manually.
app = Flask(__name__)

# Enable CORS (Cross-Origin Resource Sharing). This allows the browser to call
# our API even if the frontend is served from a slightly different origin.
# For a beginner project this just prevents annoying "blocked by CORS" errors.
CORS(app)

# Tell SQLAlchemy where the database file is.
# We build an absolute path so it works the same locally and on Render.
basedir = os.path.abspath(os.path.dirname(__file__))
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///" + os.path.join(basedir, "study.db")
# Turn off a feature we don't need (saves memory and removes a warning).
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

# Connect our db object (from database.py) to this Flask app.
db.init_app(app)

# Create the database tables if they don't already exist.
# app_context() gives SQLAlchemy access to the app's configuration.
with app.app_context():
    db.create_all()


# -----------------------------------------------------------------------------
# 2. SERVE THE FRONTEND PAGE
# -----------------------------------------------------------------------------

@app.route("/")
def home():
    """
    When someone visits the root URL ("/"), send them the main HTML page.
    render_template looks inside the "templates" folder for index.html.
    """
    return render_template("index.html")


# -----------------------------------------------------------------------------
# 3. API ROUTE: ADD A NEW PROBLEM  (POST /problems)
# -----------------------------------------------------------------------------

@app.route("/problems", methods=["POST"])
def add_problem():
    """
    Receive a new problem from the frontend (sent as JSON) and save it.
    """
    # Read the JSON body that the frontend sent with fetch().
    data = request.get_json()

    # Basic validation: make sure required fields are present.
    # We use .get() so missing keys give None instead of crashing.
    title = (data.get("title") or "").strip()
    difficulty = data.get("difficulty")
    topic = data.get("topic")
    date_solved = data.get("date_solved")
    notes = data.get("notes", "")

    # If anything required is missing, send back an error with status code 400.
    if not title or not difficulty or not topic or not date_solved:
        return jsonify({"error": "Title, difficulty, topic, and date are required."}), 400

    # Create a new Problem object (a new row).
    new_problem = Problem(
        title=title,
        difficulty=difficulty,
        topic=topic,
        date_solved=date_solved,
        notes=notes,
    )

    # Add it to the database session and commit (save) it.
    db.session.add(new_problem)
    db.session.commit()

    # Send the created problem back as JSON, with status 201 (Created).
    return jsonify(new_problem.to_dict()), 201


# -----------------------------------------------------------------------------
# 4. API ROUTE: GET ALL PROBLEMS  (GET /problems)
# -----------------------------------------------------------------------------

@app.route("/problems", methods=["GET"])
def get_problems():
    """
    Return every problem in the database as a JSON list.
    We order by date_solved (newest first) so the table looks tidy by default.
    """
    problems = Problem.query.order_by(Problem.date_solved.desc()).all()

    # Convert each Problem object into a dictionary using our to_dict() helper.
    return jsonify([p.to_dict() for p in problems])


# -----------------------------------------------------------------------------
# 5. API ROUTE: DELETE A PROBLEM  (DELETE /problems/<id>)
# -----------------------------------------------------------------------------

@app.route("/problems/<int:problem_id>", methods=["DELETE"])
def delete_problem(problem_id):
    """
    Delete the problem whose id matches the number in the URL.
    Example: DELETE /problems/3 removes the problem with id 3.
    """
    # Look up the problem. If it doesn't exist, automatically return 404.
    problem = Problem.query.get_or_404(problem_id)

    db.session.delete(problem)
    db.session.commit()

    return jsonify({"message": "Problem deleted."})


# -----------------------------------------------------------------------------
# 6. API ROUTE: GET STATISTICS  (GET /stats)
# -----------------------------------------------------------------------------

@app.route("/stats", methods=["GET"])
def get_stats():
    """
    Calculate and return all the numbers the dashboard needs:
      - total number of problems solved
      - current streak (consecutive days ending today or yesterday)
      - difficulty breakdown (Easy / Medium / Hard counts)
      - topic breakdown (count per topic)
      - weak areas (the 3 topics with the fewest problems)
    """
    problems = Problem.query.all()

    # --- Total solved ---
    total = len(problems)

    # --- Difficulty breakdown ---
    # Start every count at 0, then add 1 for each matching problem.
    difficulty_counts = {"Easy": 0, "Medium": 0, "Hard": 0}
    for p in problems:
        if p.difficulty in difficulty_counts:
            difficulty_counts[p.difficulty] += 1

    # --- Topic breakdown ---
    # A dictionary mapping each topic -> how many problems use that topic.
    topic_counts = {}
    for p in problems:
        topic_counts[p.topic] = topic_counts.get(p.topic, 0) + 1

    # --- Weak areas: the 3 topics with the FEWEST problems ---
    # Sort the topics by their count (smallest first) and take the first 3.
    sorted_topics = sorted(topic_counts.items(), key=lambda item: item[1])
    weak_areas = [{"topic": t, "count": c} for t, c in sorted_topics[:3]]

    # --- Current streak (consecutive days solved) ---
    streak = calculate_streak(problems)

    # Bundle everything into one dictionary and send it as JSON.
    return jsonify({
        "total": total,
        "streak": streak,
        "difficulty": difficulty_counts,
        "topics": topic_counts,
        "weak_areas": weak_areas,
    })


def calculate_streak(problems):
    """
    Work out the current streak = number of consecutive days, ending today
    (or yesterday), on which at least one problem was solved.

    Example: if you solved problems today, yesterday, and the day before,
    your streak is 3. If you skipped today but solved yesterday and the day
    before, your streak is 2 (we still count it as "current" until a full
    day is missed).
    """
    if not problems:
        return 0

    # Collect the unique set of dates (as date objects) when problems were solved.
    solved_dates = set()
    for p in problems:
        try:
            # Convert the "YYYY-MM-DD" text into a real date object.
            d = datetime.strptime(p.date_solved, "%Y-%m-%d").date()
            solved_dates.add(d)
        except (ValueError, TypeError):
            # Skip any badly formatted dates rather than crashing.
            continue

    if not solved_dates:
        return 0

    today = datetime.now().date()

    # Decide where the streak should start counting from.
    # If they solved something today, start from today.
    # Otherwise, if they solved something yesterday, start from yesterday.
    # If neither, the current streak is 0 (a full day was missed).
    if today in solved_dates:
        current_day = today
    elif (today - timedelta(days=1)) in solved_dates:
        current_day = today - timedelta(days=1)
    else:
        return 0

    # Count backwards one day at a time while each day exists in our set.
    streak = 0
    while current_day in solved_dates:
        streak += 1
        current_day -= timedelta(days=1)

    return streak


# -----------------------------------------------------------------------------
# 7. RUN THE APP LOCALLY
# -----------------------------------------------------------------------------
# This block only runs when you start the file directly with `python app.py`.
# On Render, gunicorn imports `app` instead, so this block is skipped there.
if __name__ == "__main__":
    # debug=True gives helpful error pages and auto-reloads on code changes.
    app.run(debug=True, port=5000)
