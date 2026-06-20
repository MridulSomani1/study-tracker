/*
  script.js
  ---------
  This file makes the page interactive. It is responsible for:
    - Loading problems & stats from the backend (using fetch())
    - Adding a new problem when the form is submitted
    - Deleting a problem
    - Drawing and re-drawing the two charts
    - Searching the table in real time
    - Sorting the table by clicking column headers
    - Dark mode toggle (saved in localStorage)
    - Exporting the log to a CSV file

  Beginner tip: fetch() is how JavaScript talks to our Flask API. It sends an
  HTTP request and returns a "promise", so we use async/await to wait for the
  response cleanly.
*/

// -----------------------------------------------------------------------------
// GLOBAL STATE
// -----------------------------------------------------------------------------
// We keep a copy of all problems in memory so search & sort are instant and
// don't need to hit the server again.
let allProblems = [];

// Remembers how the table is currently sorted.
let sortKey = "date_solved"; // which column we sort by
let sortAsc = false;         // false = descending (newest/biggest first)

// We store references to the Chart.js charts so we can destroy and rebuild
// them whenever the data changes.
let difficultyChart = null;
let topicChart = null;


// -----------------------------------------------------------------------------
// RUN ONCE THE PAGE HTML HAS LOADED
// -----------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", () => {
  setupTheme();          // apply saved dark/light mode
  setupForm();           // listen for new-problem submissions
  setupSearch();         // listen for typing in the search box
  setupSorting();        // listen for clicks on table headers
  setupExport();         // listen for the CSV export button

  // Default the date field to today so it's quick to log a problem.
  document.getElementById("date_solved").valueAsDate = new Date();

  // Load existing data from the backend and draw everything.
  refresh();
});


// -----------------------------------------------------------------------------
// REFRESH: reload problems + stats from the server, then redraw the UI.
// Called on startup and after every add/delete so the page always matches the DB.
// -----------------------------------------------------------------------------
async function refresh() {
  await loadProblems();
  await loadStats();
}


// -----------------------------------------------------------------------------
// LOAD PROBLEMS (GET /problems)
// -----------------------------------------------------------------------------
async function loadProblems() {
  // Ask the backend for all problems.
  const response = await fetch("/problems");
  allProblems = await response.json(); // parse the JSON list into an array

  // Show them in the table (respecting current search + sort).
  renderTable();
}


// -----------------------------------------------------------------------------
// LOAD STATS (GET /stats)
// -----------------------------------------------------------------------------
async function loadStats() {
  const response = await fetch("/stats");
  const stats = await response.json();

  // Fill in the dashboard numbers.
  document.getElementById("stat-total").textContent = stats.total;
  document.getElementById("stat-streak").textContent = stats.streak;
  document.getElementById("stat-easy").textContent = stats.difficulty.Easy;
  document.getElementById("stat-medium").textContent = stats.difficulty.Medium;
  document.getElementById("stat-hard").textContent = stats.difficulty.Hard;

  // Update the weak-areas list and both charts.
  renderWeakAreas(stats.weak_areas);
  renderCharts(stats);
}


// -----------------------------------------------------------------------------
// ADD A PROBLEM (POST /problems)
// -----------------------------------------------------------------------------
function setupForm() {
  const form = document.getElementById("problem-form");

  form.addEventListener("submit", async (event) => {
    // Stop the browser from reloading the page (the default for form submit).
    event.preventDefault();

    // Gather the values the user typed.
    const newProblem = {
      title: document.getElementById("title").value.trim(),
      difficulty: document.getElementById("difficulty").value,
      topic: document.getElementById("topic").value,
      date_solved: document.getElementById("date_solved").value,
      notes: document.getElementById("notes").value.trim(),
    };

    // Send it to the backend as JSON.
    const response = await fetch("/problems", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newProblem),
    });

    if (response.ok) {
      // Clear the form for the next entry...
      form.reset();
      // ...but keep the date defaulted to today.
      document.getElementById("date_solved").valueAsDate = new Date();
      // Reload data so the table, stats, and CHARTS all update automatically.
      refresh();
    } else {
      // The backend rejected it (e.g. missing field). Show the error.
      const err = await response.json();
      alert(err.error || "Something went wrong adding the problem.");
    }
  });
}


// -----------------------------------------------------------------------------
// DELETE A PROBLEM (DELETE /problems/<id>)
// -----------------------------------------------------------------------------
async function deleteProblem(id) {
  // Ask for confirmation so we don't delete by accident.
  if (!confirm("Delete this problem?")) return;

  await fetch(`/problems/${id}`, { method: "DELETE" });

  // Reload everything so stats and charts stay correct.
  refresh();
}


// -----------------------------------------------------------------------------
// RENDER THE TABLE (with current search filter + sort applied)
// -----------------------------------------------------------------------------
function renderTable() {
  const tbody = document.getElementById("problems-body");
  const emptyMessage = document.getElementById("empty-message");
  const searchTerm = document.getElementById("search").value.toLowerCase();

  // 1) Filter by the search term (match anywhere in the title).
  let rows = allProblems.filter((p) =>
    p.title.toLowerCase().includes(searchTerm)
  );

  // 2) Sort the filtered rows by the chosen column.
  rows.sort((a, b) => {
    let valA = a[sortKey];
    let valB = b[sortKey];

    // For difficulty, sort by Easy < Medium < Hard rather than alphabetically.
    if (sortKey === "difficulty") {
      const order = { Easy: 1, Medium: 2, Hard: 3 };
      valA = order[valA];
      valB = order[valB];
    } else {
      // For text, compare in lowercase so sorting is case-insensitive.
      valA = String(valA).toLowerCase();
      valB = String(valB).toLowerCase();
    }

    if (valA < valB) return sortAsc ? -1 : 1;
    if (valA > valB) return sortAsc ? 1 : -1;
    return 0;
  });

  // 3) Build the HTML for each row.
  tbody.innerHTML = ""; // clear the old rows first
  rows.forEach((p) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(p.title)}</td>
      <td><span class="badge ${p.difficulty}">${p.difficulty}</span></td>
      <td>${escapeHtml(p.topic)}</td>
      <td>${p.date_solved}</td>
      <td>${escapeHtml(p.notes)}</td>
      <td><button class="delete-btn" title="Delete">🗑️</button></td>
    `;
    // Attach the delete handler to this row's button.
    tr.querySelector(".delete-btn").addEventListener("click", () =>
      deleteProblem(p.id)
    );
    tbody.appendChild(tr);
  });

  // 4) Show the "empty" message only when there are no rows to display.
  emptyMessage.style.display = rows.length === 0 ? "block" : "none";
}


// -----------------------------------------------------------------------------
// RENDER WEAK AREAS (the 3 topics with the fewest problems)
// -----------------------------------------------------------------------------
function renderWeakAreas(weakAreas) {
  const list = document.getElementById("weak-areas-list");
  list.innerHTML = "";

  // If no problems have been logged yet, show a friendly hint.
  if (!weakAreas || weakAreas.length === 0) {
    list.innerHTML = "<li>Log some problems to see your weak areas.</li>";
    return;
  }

  // Create one red "pill" per weak topic.
  weakAreas.forEach((area) => {
    const li = document.createElement("li");
    li.textContent = `${area.topic} (${area.count})`;
    list.appendChild(li);
  });
}


// -----------------------------------------------------------------------------
// RENDER CHARTS (donut for difficulty, bar for topics)
// These are destroyed and rebuilt each refresh so they always show fresh data.
// -----------------------------------------------------------------------------
function renderCharts(stats) {
  // --- DONUT CHART: difficulty breakdown ---
  const diffCtx = document.getElementById("difficultyChart");

  // If a chart already exists, destroy it first to avoid overlap/flicker.
  if (difficultyChart) difficultyChart.destroy();

  difficultyChart = new Chart(diffCtx, {
    type: "doughnut",
    data: {
      labels: ["Easy", "Medium", "Hard"],
      datasets: [
        {
          data: [
            stats.difficulty.Easy,
            stats.difficulty.Medium,
            stats.difficulty.Hard,
          ],
          // Green / orange / red to match the difficulty colors.
          backgroundColor: ["#22c55e", "#f59e0b", "#ef4444"],
          borderWidth: 0,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: "bottom" },
      },
    },
  });

  // --- BAR CHART: problems per topic ---
  const topicCtx = document.getElementById("topicChart");

  if (topicChart) topicChart.destroy();

  // The topics object looks like { "Arrays": 5, "Trees": 2, ... }.
  const topicLabels = Object.keys(stats.topics);
  const topicValues = Object.values(stats.topics);

  topicChart = new Chart(topicCtx, {
    type: "bar",
    data: {
      labels: topicLabels,
      datasets: [
        {
          label: "Problems solved",
          data: topicValues,
          backgroundColor: "#6366f1",
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: { display: false },
      },
      scales: {
        // Force whole-number ticks (you can't solve half a problem).
        y: { beginAtZero: true, ticks: { precision: 0 } },
      },
    },
  });
}


// -----------------------------------------------------------------------------
// SEARCH: filter the table as the user types (real time)
// -----------------------------------------------------------------------------
function setupSearch() {
  document
    .getElementById("search")
    .addEventListener("input", () => renderTable());
}


// -----------------------------------------------------------------------------
// SORTING: click a column header to sort by that column
// -----------------------------------------------------------------------------
function setupSorting() {
  document.querySelectorAll(".sortable").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.sort; // e.g. "title" or "date_solved"

      // Clicking the same column again flips the direction.
      if (sortKey === key) {
        sortAsc = !sortAsc;
      } else {
        sortKey = key;
        sortAsc = true; // a new column starts ascending
      }
      renderTable();
    });
  });
}


// -----------------------------------------------------------------------------
// DARK MODE TOGGLE (saved to localStorage so it sticks between visits)
// -----------------------------------------------------------------------------
function setupTheme() {
  const toggle = document.getElementById("theme-toggle");

  // Read the saved preference from the browser's localStorage.
  const savedTheme = localStorage.getItem("theme");
  if (savedTheme === "dark") {
    document.body.classList.add("dark");
    toggle.textContent = "☀️"; // show sun when in dark mode
  }

  // When clicked, flip the theme and remember the choice.
  toggle.addEventListener("click", () => {
    document.body.classList.toggle("dark");
    const isDark = document.body.classList.contains("dark");
    toggle.textContent = isDark ? "☀️" : "🌙";
    localStorage.setItem("theme", isDark ? "dark" : "light");
  });
}


// -----------------------------------------------------------------------------
// EXPORT TO CSV: download the full log as a .csv file
// -----------------------------------------------------------------------------
function setupExport() {
  document.getElementById("export-csv").addEventListener("click", () => {
    if (allProblems.length === 0) {
      alert("Nothing to export yet!");
      return;
    }

    // Build the CSV text. First line = column headers.
    const headers = ["Title", "Difficulty", "Topic", "Date Solved", "Notes"];
    const lines = [headers.join(",")];

    // Add one line per problem, escaping each field so commas/quotes are safe.
    allProblems.forEach((p) => {
      const row = [
        csvField(p.title),
        csvField(p.difficulty),
        csvField(p.topic),
        csvField(p.date_solved),
        csvField(p.notes),
      ];
      lines.push(row.join(","));
    });

    const csvText = lines.join("\n");

    // Turn the text into a downloadable file using a temporary link.
    const blob = new Blob([csvText], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "study-log.csv";
    link.click();
    URL.revokeObjectURL(url); // clean up
  });
}


// -----------------------------------------------------------------------------
// SMALL HELPER FUNCTIONS
// -----------------------------------------------------------------------------

// Make a value safe for a CSV cell: wrap in quotes and escape inner quotes.
function csvField(value) {
  const text = String(value == null ? "" : value);
  return `"${text.replace(/"/g, '""')}"`;
}

// Prevent HTML injection when inserting user text into the table.
// (Turns characters like < and > into harmless display text.)
function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = value == null ? "" : value;
  return div.innerHTML;
}
