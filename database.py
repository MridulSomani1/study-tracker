"""
database.py
-----------
This file sets up our database connection object.

We use Flask-SQLAlchemy, which is a "wrapper" around SQLAlchemy that makes it
easy to use inside a Flask app. SQLAlchemy is an ORM (Object Relational Mapper):
instead of writing raw SQL, we work with normal Python classes and objects, and
SQLAlchemy translates that into SQL for the SQLite database.

We create the `db` object here (and ONLY here) so that both app.py and models.py
can import the SAME object. If we created it in two places we'd get errors.
"""

from flask_sqlalchemy import SQLAlchemy

# Create the database object. We will "attach" it to our Flask app in app.py.
db = SQLAlchemy()
