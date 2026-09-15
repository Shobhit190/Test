/**
 * A clean, downloadable snapshot report: one row per employee, covering
 * goal status, KRA weightage, Progress Tracker completion, and Role
 * Readiness -- replaces the old "Report" tab (which just dumped 17 columns
 * into a tab in this same Sheet). See generateReportDownload() in Code.gs
 * for the RPC that calls buildReportRows_() below and hands the result to
 * buildReportXlsxBase64_() to turn into an actual .xlsx file the browser
 * downloads. Nothing here writes to this Spreadsheet -- the temp Sheet
 * buildReportXlsxBase64_() creates for formatting purposes is deleted
 * again before the RPC returns.
 */

/**
 * Assembles the report's headers + one row per employee. Column order is
 * grouped conceptually -- Identity, Goal, Progress, Role Readiness --
 * even though it's a single flat header row (no merged group-header row,
 * to keep this simple and reliable). Shared by both the HR (org-wide) and
 * Manager (their downline) report -- the caller (generateReportDownload
 * in Code.gs) decides which employees to pass in.
 */
function buildReportRows_(employees) {
  var cycle = getActiveCycle_();

  var goals = readTable(TABLES.GOALS.name, TABLES.GOALS.headers).filter(function (g) {
    return g.cycleId === cycle.id;
  });
  var goalsByEmployee = indexBy_(goals, "employeeId");

  var allKras = readTable(TABLES.KRAS.name, TABLES.KRAS.headers);
  var krasByGoal = groupBy_(allKras, "goalId");

  var levels = readTable(TABLES.PROMOTION_LEVELS.name, TABLES.PROMOTION_LEVELS.headers);
  var levelsById = indexBy_(levels, "id");

  var compMapRows = readTable(TABLES.PROMOTION_COMPETENCY_MAP.name, TABLES.PROMOTION_COMPETENCY_MAP.headers);
  var compCountByLevelId = {};
  compMapRows.forEach(function (m) {
    compCountByLevelId[m.levelId] = (compCountByLevelId[m.levelId] || 0) + 1;
  });

  var allRatings = readTable(TABLES.PROMOTION_RATINGS.name, TABLES.PROMOTION_RATINGS.headers);
  var ratingsByEmployee = groupBy_(allRatings, "employeeId");

  var headers = [
    "Employee Code",
    "Name",
    "Designation",
    "Reporting Manager",
    "Goal Status",
    "KRA Count",
    "Total KRA Weightage",
    "Goal Progress %",
    "Current Level",
    "Target Level",
    "Competencies Rated",
    "Avg Self-Rating (1-10)",
  ];

  var rows = employees
    .slice()
    .sort(function (a, b) {
      return a.name.localeCompare(b.name);
    })
    .map(function (emp) {
      var goal = goalsByEmployee[emp.id];
      var kras = goal ? krasByGoal[goal.id] || [] : [];
      var totalWeight = kras.reduce(function (sum, k) {
        return sum + (Number(k.weight) || 0);
      }, 0);

      var currentLevel = emp.promotionLevelId ? levelsById[emp.promotionLevelId] : null;
      var nextLevel = currentLevel
        ? levels.filter(function (l) {
            return Number(l.order) === Number(currentLevel.order) + 1;
          })[0]
        : null;
      var targetLevel = nextLevel || currentLevel;

      var ratings = ratingsByEmployee[emp.id] || [];
      var avgRating = ratings.length
        ? Math.round(
            (ratings.reduce(function (sum, r) {
              return sum + Number(r.subLevel || 0);
            }, 0) /
              ratings.length) *
              10
          ) / 10
        : "";
      var requiredCount = targetLevel ? compCountByLevelId[targetLevel.id] || 0 : 0;
      var ratedVsRequired = requiredCount ? ratings.length + " / " + requiredCount : ratings.length ? String(ratings.length) : "";

      var progress = getProgressTrackerData_(emp.id);
      var progressPct = progress.available ? Math.round(progress.goalCompletionPct) : null;
      var goalStatus = goal ? goal.status : "NOT STARTED";

      return {
        values: [
          emp.employeeCode,
          emp.name,
          emp.designationName,
          emp.managerName,
          goalStatus,
          kras.length,
          totalWeight,
          progressPct === null ? "" : progressPct,
          currentLevel ? currentLevel.name : "",
          targetLevel ? targetLevel.name : "",
          ratedVsRequired,
          avgRating,
        ],
        goalStatus: goalStatus,
        progressPct: progressPct,
      };
    });

  return { headers: headers, rows: rows };
}

/**
 * Turns assembled report rows into a downloadable .xlsx: builds a
 * temporary Google Sheet (real spreadsheet formatting -- bold header,
 * colored status cells -- isn't something Apps Script can write directly
 * into xlsx bytes, so a real Sheet is the only way to get it), formats
 * it, exports it through Sheets' own export endpoint, deletes the temp
 * file, and returns the bytes as base64 for the client to turn into a
 * real browser download. The temp file exists only for this one call --
 * nothing is left behind in Drive.
 */
function buildReportXlsxBase64_(title, headers, rows) {
  var statusColors = {
    DRAFT: "#f0ecee",
    SUBMITTED: "#e2ebfb",
    APPROVED: "#e1f3e6",
    RETURNED: "#fdecdd",
    "NOT STARTED": "#f0ecee",
  };
  var statusCol = headers.indexOf("Goal Status") + 1;
  var progressCol = headers.indexOf("Goal Progress %") + 1;

  var ss = SpreadsheetApp.create(title);
  var sheet = ss.getSheets()[0];

  sheet
    .getRange(1, 1, 1, headers.length)
    .setValues([headers])
    .setFontWeight("bold")
    .setBackground("#450a3f")
    .setFontColor("#ffffff");
  sheet.setFrozenRows(1);

  if (rows.length > 0) {
    var values = rows.map(function (r) {
      return r.values;
    });
    sheet.getRange(2, 1, values.length, headers.length).setValues(values);

    rows.forEach(function (r, i) {
      var rowNum = i + 2;
      if (statusCol > 0) {
        sheet.getRange(rowNum, statusCol).setBackground(statusColors[r.goalStatus] || "#ffffff");
      }
      if (progressCol > 0 && r.progressPct !== null) {
        var bg = r.progressPct >= 100 ? "#e1f3e6" : r.progressPct >= 50 ? "#faf1e0" : "#fdefee";
        sheet.getRange(rowNum, progressCol).setBackground(bg);
      }
    });
  }

  sheet.autoResizeColumns(1, headers.length);
  SpreadsheetApp.flush();

  var exportUrl = "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/export?format=xlsx";
  var response = UrlFetchApp.fetch(exportUrl, {
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  var base64 = Utilities.base64Encode(response.getBlob().getBytes());

  DriveApp.getFileById(ss.getId()).setTrashed(true);

  return base64;
}
