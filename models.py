"""
models.py
---------
This file defines the SHAPE of our data — what a "Problem" looks like in the
database. Each class here becomes a table; each attribute becomes a column.

Think of the Problem class as a blueprint: every time you log a LeetCode
problem, we create one Problem object, and SQLAlchemy saves it as one row in
the "problem" table inside our SQLite database.
"""

from database import db


# The Problem model = one solved problem entry.
class Problem(db.Model):
    # --- Columns (the fields stored for each problem) ---

    # Unique ID for every row. primary_key=True means it auto-increments
    # (1, 2, 3, ...) and uniquely identifies each problem.
    id = db.Column(db.Integer, primary_key=True)

    # The problem title, e.g. "Two Sum". Cannot be empty (nullable=False).
    title = db.Column(db.String(200), nullable=False)

    # Difficulty: "Easy", "Medium", or "Hard".
    difficulty = db.Column(db.String(20), nullable=False)

    # Topic: "Arrays", "Strings", "Trees", etc.
    topic = db.Column(db.String(50), nullable=False)

    # The date the problem was solved, stored as text "YYYY-MM-DD".
    # Storing as text keeps things simple for a beginner project.
    date_solved = db.Column(db.String(20), nullable=False)

    # Optional notes about the problem (can be empty).
    notes = db.Column(db.Text, nullable=True)

    def to_dict(self):
        """
        Convert this Problem object into a plain Python dictionary.

        Why? Because we want to send data to the browser as JSON, and JSON is
        basically a dictionary. This helper makes that conversion clean and
        reusable everywhere in app.py.
        """
        return {
            "id": self.id,
            "title": self.title,
            "difficulty": self.difficulty,
            "topic": self.topic,
            "date_solved": self.date_solved,
            "notes": self.notes or "",  # send "" instead of None for empty notes
        }
