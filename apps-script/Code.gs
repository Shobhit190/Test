/**
 * Web app entry point + RPC functions callable from the client via
 * google.script.run. Every RPC takes the calling user's id as its
 * first argument (the browser holds it in memory after login and
 * passes it back on each call) and re-checks authorization server-side.
 */

function doGet() {
  return HtmlService.createTemplateFromFile("Index")
    .evaluate()
    .setTitle("Elevate Goal Setting Portal")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/** RPC: dashboard data for the logged-in user. */
function getDashboard(userId) {
  resetTableCache_();
  var user = requireUser_(userId);
  var cycle = getActiveCycle_();
  var myGoal = getOrCreateGoal_(userId);

  var teamGoals = [];
  if (user.systemRole === "MANAGER" || user.systemRole === "HR_ADMIN") {
    var users = readEmployeesResolved_();
    var relevantIds =
      user.systemRole === "HR_ADMIN"
        ? users.map(function (u) {
            return u.id;
          })
        : getDownlineIds_(users, userId);
    var usersById = indexBy_(users, "id");

    var goals = readTable(TABLES.GOALS.name, TABLES.GOALS.headers).filter(function (g) {
      return g.cycleId === cycle.id && relevantIds.indexOf(g.employeeId) !== -1;
    });
    teamGoals = goals
      .map(function (g) {
        var emp = usersById[g.employeeId];
        return {
          id: g.id,
          status: g.status,
          employeeName: emp ? emp.name : "Unknown",
          designationName: emp ? emp.designationName : null,
          isDirectReport: !!emp && emp.managerId === userId,
        };
      })
      .sort(function (a, b) {
        return a.employeeName.localeCompare(b.employeeName);
      });
  }

  return {
    cycleName: cycle.name,
    myGoal: myGoal,
    teamGoals: teamGoals,
    isManagerOrHr: user.systemRole === "MANAGER" || user.systemRole === "HR_ADMIN",
    isHrAdmin: user.systemRole === "HR_ADMIN",
    profile: {
      employeeCode: user.id,
      name: user.name,
      brand: user.brand,
      entity: user.entity,
      designationName: user.designationName,
      managerName: user.managerName,
      goalCycle: user.goalCycle,
      assessmentPeriod: user.assessmentPeriod,
    },
  };
}

/** RPC: the employee's own goal-editing screen. */
function getGoalScreen(userId) {
  resetTableCache_();
  requireUser_(userId);
  var goal = getOrCreateGoal_(userId);
  var editable = goal.status === "DRAFT" || goal.status === "RETURNED";
  return {
    goal: goal,
    editable: editable,
  };
}

/** RPC: replace this goal's KRAs/KPIs with the given (unvalidated) draft content. */
function saveGoalDraft(userId, goalId, kras) {
  resetTableCache_();
  var user = requireUser_(userId);
  var goal = findOne_(TABLES.GOALS.name, TABLES.GOALS.headers, function (g) {
    return g.id === goalId;
  });
  if (!goal) return { ok: false, errors: ["Goal not found."] };
  if (goal.employeeId !== userId) return { ok: false, errors: ["You can only edit your own goal."] };
  if (goal.status !== "DRAFT" && goal.status !== "RETURNED") {
    return { ok: false, errors: ["This goal is not editable in its current state."] };
  }

  deleteRowsWhere(TABLES.KPIS.name, TABLES.KPIS.headers, function (kpi) {
    var kraIds = readTable(TABLES.KRAS.name, TABLES.KRAS.headers)
      .filter(function (k) {
        return k.goalId === goalId;
      })
      .map(function (k) {
        return k.id;
      });
    return kraIds.indexOf(kpi.kraId) !== -1;
  });
  deleteRowsWhere(TABLES.KRAS.name, TABLES.KRAS.headers, function (k) {
    return k.goalId === goalId;
  });

  kras.forEach(function (kra, index) {
    var title = str_(kra.title).trim();
    if (!title) return;
    var kraRow = insertRow(TABLES.KRAS.name, TABLES.KRAS.headers, {
      goalId: goalId,
      title: title,
      description: str_(kra.description).trim(),
      weight: Math.round(Number(kra.weight) || 0),
      order: index,
      employeeName: user.name,
    });
    (kra.kpis || [])
      .slice(0, MAX_KPIS_PER_KRA)
      .filter(function (kpi) {
        return str_(kpi.title).trim();
      })
      .forEach(function (kpi, kpiIndex) {
        insertRow(TABLES.KPIS.name, TABLES.KPIS.headers, {
          kraId: kraRow.id,
          title: str_(kpi.title).trim(),
          target: str_(kpi.target).trim(),
          order: kpiIndex,
          weight: Math.round(Number(kpi.weight) || 0),
          uom: str_(kpi.uom).trim(),
          employeeName: user.name,
          kraTitle: title,
        });
      });
  });

  updateRowById(TABLES.GOALS.name, TABLES.GOALS.headers, goalId, {
    updatedAt: new Date().toISOString(),
  });

  return { ok: true, errors: [] };
}

/** RPC: validate and submit a goal for manager approval. */
function submitGoal(userId, goalId) {
  resetTableCache_();
  requireUser_(userId);
  var goal = getFullGoal_(goalId);
  if (!goal) return { ok: false, errors: ["Goal not found."] };
  if (goal.employeeId !== userId) return { ok: false, errors: ["You can only submit your own goal."] };
  if (goal.status !== "DRAFT" && goal.status !== "RETURNED") {
    return { ok: false, errors: ["This goal has already been submitted."] };
  }

  var errors = validateKras_(goal.kras).concat(validatePromotionRatingsComplete_(userId));
  if (errors.length > 0) return { ok: false, errors: errors };

  var now = new Date().toISOString();
  updateRowById(TABLES.GOALS.name, TABLES.GOALS.headers, goalId, {
    status: "SUBMITTED",
    submittedAt: now,
    updatedAt: now,
  });
  insertRow(TABLES.APPROVAL_HISTORY.name, TABLES.APPROVAL_HISTORY.headers, {
    goalId: goalId,
    action: "SUBMIT",
    actorId: userId,
    comment: "",
    createdAt: now,
  });

  return { ok: true, errors: [] };
}

/**
 * RPC: the employee's promotion-readiness self-assessment screen. Not part
 * of goal-setting -- shows the competencies required for their *next*
 * Business Role level (or their own, if already at the top), for them to
 * self-rate against. Always editable, saved independently of any goal.
 */
function getPromotionScreen(userId) {
  resetTableCache_();
  requireUser_(userId);
  var goal = getOrCreateGoal_(userId);
  var info = getPromotionCompetenciesForUser_(userId);
  var existing = readTable(TABLES.PROMOTION_RATINGS.name, TABLES.PROMOTION_RATINGS.headers).filter(function (r) {
    return r.employeeId === userId;
  });
  return {
    currentLevelName: info.currentLevelName,
    targetLevelName: info.targetLevelName,
    isTopLevel: info.isTopLevel,
    options: info.options,
    targetMaturityMin: info.targetMaturityMin,
    targetMaturityMax: info.targetMaturityMax,
    ratings: existing.map(function (r) {
      return { competencyId: r.competencyId, subLevel: Number(r.subLevel), selfComment: r.selfComment };
    }),
    editable: goal.status === "DRAFT" || goal.status === "RETURNED",
    goalStatus: goal.status,
  };
}

/**
 * RPC: replace the employee's promotion-readiness self-ratings wholesale.
 * Gated the same way saveGoalDraft is: ratings are part of the same
 * submit/approve/return package as the KRAs now, so once the employee's
 * current-cycle goal is SUBMITTED or APPROVED, ratings lock along with it
 * until a manager returns it (or a new cycle starts a fresh, editable goal).
 */
function savePromotionRatings(userId, ratings) {
  resetTableCache_();
  requireUser_(userId);
  var goal = getOrCreateGoal_(userId);
  if (goal.status !== "DRAFT" && goal.status !== "RETURNED") {
    return { ok: false, errors: ["This goal is not editable in its current state."] };
  }
  deleteRowsWhere(TABLES.PROMOTION_RATINGS.name, TABLES.PROMOTION_RATINGS.headers, function (r) {
    return r.employeeId === userId;
  });
  var now = new Date().toISOString();
  ratings.forEach(function (r) {
    insertRow(TABLES.PROMOTION_RATINGS.name, TABLES.PROMOTION_RATINGS.headers, {
      employeeId: userId,
      competencyId: r.competencyId,
      subLevel: r.subLevel,
      selfComment: str_(r.selfComment).trim(),
      updatedAt: now,
    });
  });
  return { ok: true, errors: [] };
}

/**
 * RPC: generates a downloadable .xlsx report. HR Admin gets everyone
 * org-wide; a Manager gets their entire downline (direct + skip-level,
 * matching what they already see on the dashboard -- this is a read-only
 * report, not an approval action, so the wider visibility is fine here).
 */
function generateReportDownload(userId) {
  resetTableCache_();
  var user = requireUser_(userId);
  if (user.systemRole !== "MANAGER" && user.systemRole !== "HR_ADMIN") {
    throw new Error("You don't have access to generate a report.");
  }

  var users = readEmployeesResolved_();
  var relevant;
  if (user.systemRole === "HR_ADMIN") {
    relevant = users;
  } else {
    var downlineIds = getDownlineIds_(users, userId);
    relevant = users.filter(function (u) {
      return downlineIds.indexOf(u.id) !== -1;
    });
  }

  var built = buildReportRows_(relevant);
  var dateStr = new Date().toISOString().slice(0, 10);
  var scopeLabel = user.systemRole === "HR_ADMIN" ? "Org-wide" : user.name;
  var title = "Elevate Goal Report - " + scopeLabel + " - " + dateStr;
  var base64 = buildReportXlsxBase64_(title, built.headers, built.rows);

  return {
    base64: base64,
    filename: title.replace(/[^A-Za-z0-9 _-]/g, "") + ".xlsx",
    rowCount: built.rows.length,
  };
}

/** RPC: the manager/HR approval queue. */
function getApprovalQueue(userId) {
  resetTableCache_();
  var user = requireUser_(userId);
  if (user.systemRole !== "MANAGER" && user.systemRole !== "HR_ADMIN") {
    throw new Error("You don't have access to the approval queue.");
  }
  var cycle = getActiveCycle_();
  var isHrAdmin = user.systemRole === "HR_ADMIN";

  var users = readEmployeesResolved_();
  var usersById = indexBy_(users, "id");

  var goals = readTable(TABLES.GOALS.name, TABLES.GOALS.headers).filter(function (g) {
    if (g.cycleId !== cycle.id) return false;
    var emp = usersById[g.employeeId];
    if (!isHrAdmin && (!emp || emp.managerId !== userId)) return false;
    return true;
  });

  function toSummary(g) {
    var emp = usersById[g.employeeId];
    return {
      id: g.id,
      status: g.status,
      employeeName: emp ? emp.name : "Unknown",
      designationName: emp ? emp.designationName : null,
      submittedAt: g.submittedAt,
    };
  }

  var pending = goals
    .filter(function (g) {
      return g.status === "SUBMITTED";
    })
    .map(toSummary)
    .sort(function (a, b) {
      return new Date(a.submittedAt) - new Date(b.submittedAt);
    });

  var decided = goals
    .filter(function (g) {
      return g.status === "APPROVED" || g.status === "RETURNED";
    })
    .map(toSummary)
    .slice(0, 10);

  return { pending: pending, decided: decided, isHrAdmin: isHrAdmin };
}

/**
 * RPC: full detail view of a single goal, for a manager/HR reviewer.
 * Includes the employee's Role Readiness competency ratings alongside the
 * KRAs -- both are reviewed and decided on together from this one screen.
 * Only reachable for goals a manager/HR can already see via the approval
 * queue (SUBMITTED or later), so an employee's still-drafting ratings are
 * never exposed here.
 */
function getApprovalDetail(userId, goalId) {
  resetTableCache_();
  var user = requireUser_(userId);
  var goal = getFullGoal_(goalId);
  if (!goal) throw new Error("Goal not found.");
  var isDirectManager = goal.employeeManagerId === userId;
  var isHrAdmin = user.systemRole === "HR_ADMIN";
  if (!isDirectManager && !isHrAdmin) {
    throw new Error("You don't have access to this goal.");
  }
  goal.promotionReadiness = getPromotionReadinessSnapshot_(goal.employeeId);
  return goal;
}

/** RPC: approve or return a submitted goal. action is "APPROVE" or "RETURN". */
/**
 * RPC: approve or return a submitted goal. action is "APPROVE" or "RETURN".
 * A direct manager or HR Admin can decide a SUBMITTED goal as usual. As a
 * separate, narrower power, HR Admin (not managers) can also RETURN a
 * goal that's already APPROVED -- e.g. to correct a mistake after the
 * fact. Note this reopens the goal for editing (status -> RETURNED, same
 * as any other return), so if the employee then edits their KRAs/KPIs,
 * saveGoalDraft recreates those rows from scratch and any Progress
 * Tracker achievement values entered against the old rows are lost --
 * the UI surfaces this as an explicit warning before HR confirms.
 */
function decideGoal(userId, goalId, action, comment) {
  resetTableCache_();
  var user = requireUser_(userId);
  var goal = findOne_(TABLES.GOALS.name, TABLES.GOALS.headers, function (g) {
    return g.id === goalId;
  });
  if (!goal) throw new Error("Goal not found.");

  var employee = requireUser_(goal.employeeId);
  var isDirectManager = employee.managerId === userId;
  var isHrAdmin = user.systemRole === "HR_ADMIN";
  if (!isDirectManager && !isHrAdmin) throw new Error("You are not authorized to review this goal.");

  if (action === "APPROVE") {
    if (goal.status !== "SUBMITTED") throw new Error("This goal is not awaiting approval.");
  } else if (action === "RETURN") {
    if (goal.status !== "SUBMITTED" && goal.status !== "APPROVED") {
      throw new Error("This goal is not awaiting approval.");
    }
    if (goal.status === "APPROVED" && !isHrAdmin) {
      throw new Error("Only HR Admin can return a goal that has already been Approved.");
    }
  } else {
    throw new Error("Unknown action: " + action);
  }

  if (action === "RETURN" && !str_(comment).trim()) {
    throw new Error("A comment is required when returning a goal for revision.");
  }

  var now = new Date().toISOString();
  if (action === "APPROVE") {
    updateRowById(TABLES.GOALS.name, TABLES.GOALS.headers, goalId, {
      status: "APPROVED",
      approvedAt: now,
      updatedAt: now,
    });
  } else {
    updateRowById(TABLES.GOALS.name, TABLES.GOALS.headers, goalId, {
      status: "RETURNED",
      updatedAt: now,
    });
  }

  insertRow(TABLES.APPROVAL_HISTORY.name, TABLES.APPROVAL_HISTORY.headers, {
    goalId: goalId,
    action: action,
    actorId: userId,
    comment: str_(comment).trim(),
    createdAt: now,
  });

  return { ok: true };
}

/**
 * RPC: the list of people a manager/HR can open a Progress Tracker for.
 * Managers see their direct reports only (progress-entry authority is
 * direct-manager-only, same as Approve/Return); HR sees everyone. Each
 * entry says whether that person's goal is Approved yet, since the
 * tracker itself isn't available until then.
 */
function getProgressTrackerTeam(userId) {
  resetTableCache_();
  var user = requireUser_(userId);
  if (user.systemRole !== "MANAGER" && user.systemRole !== "HR_ADMIN") {
    throw new Error("You don't have access to the Progress Tracker for other people.");
  }
  var cycle = getActiveCycle_();
  var users = readEmployeesResolved_();
  var relevant =
    user.systemRole === "HR_ADMIN"
      ? users.filter(function (u) {
          return u.id !== userId;
        })
      : users.filter(function (u) {
          return u.managerId === userId;
        });

  var goals = readTable(TABLES.GOALS.name, TABLES.GOALS.headers).filter(function (g) {
    return g.cycleId === cycle.id;
  });
  var goalsByEmployee = indexBy_(goals, "employeeId");

  return relevant
    .map(function (u) {
      var goal = goalsByEmployee[u.id];
      var available = !!goal && goal.status === "APPROVED";
      return {
        employeeId: u.id,
        employeeName: u.name,
        designationName: u.designationName,
        goalStatus: goal ? goal.status : "DRAFT",
        available: available,
        goalCompletionPct: available ? getProgressTrackerData_(u.id).goalCompletionPct : null,
      };
    })
    .sort(function (a, b) {
      return a.employeeName.localeCompare(b.employeeName);
    });
}

/**
 * RPC: the Progress Tracker screen for one employee (defaults to the
 * caller themself). Viewing someone else's requires being their direct
 * manager or HR Admin -- see getProgressTrackerData_ in Repository.gs for
 * the Approved-only availability rule and the completion-percentage math.
 */
function getProgressTracker(userId, employeeId) {
  resetTableCache_();
  var user = requireUser_(userId);
  var targetId = employeeId || userId;
  var canEdit = false;
  if (targetId !== userId) {
    var target = requireUser_(targetId);
    var isDirectManager = target.managerId === userId;
    var isHrAdmin = user.systemRole === "HR_ADMIN";
    if (!isDirectManager && !isHrAdmin) {
      throw new Error("You don't have access to this person's progress tracker.");
    }
    canEdit = true;
  }
  var data = getProgressTrackerData_(targetId);
  data.canEdit = canEdit;
  return data;
}

/**
 * RPC: bulk-saves achievement values for one employee's Progress Tracker.
 * Only their direct manager or HR Admin may call this, and only once the
 * goal is Approved. kraUpdates: [{ id: kraId, achievement, kpis: [{ id:
 * kpiId, achievement }] }] -- a KRA's own achievement is written only when
 * it has zero KPIs (otherwise its progress is always computed from its
 * KPIs, so a stray value sent for a KRA that does have KPIs is silently
 * ignored rather than failing the whole save).
 */
function saveProgress(userId, employeeId, kraUpdates) {
  resetTableCache_();
  var user = requireUser_(userId);
  var employee = requireUser_(employeeId);
  var isDirectManager = employee.managerId === userId;
  var isHrAdmin = user.systemRole === "HR_ADMIN";
  if (!isDirectManager && !isHrAdmin) {
    throw new Error("You are not authorized to update this person's progress.");
  }

  var cycle = getActiveCycle_();
  var goal = findOne_(TABLES.GOALS.name, TABLES.GOALS.headers, function (g) {
    return g.employeeId === employeeId && g.cycleId === cycle.id;
  });
  if (!goal || goal.status !== "APPROVED") {
    throw new Error("Progress can only be tracked once this person's goal is Approved.");
  }

  var allKras = readTable(TABLES.KRAS.name, TABLES.KRAS.headers).filter(function (k) {
    return k.goalId === goal.id;
  });
  var krasById = indexBy_(allKras, "id");
  var allKpis = readTable(TABLES.KPIS.name, TABLES.KPIS.headers);
  var kpisById = indexBy_(allKpis, "id");

  (kraUpdates || []).forEach(function (kraUpdate) {
    var kra = krasById[kraUpdate.id];
    if (!kra) return; // ignore rows that don't belong to this goal
    var kraHasKpis = allKpis.some(function (kpi) {
      return kpi.kraId === kra.id;
    });
    if (!kraHasKpis && kraUpdate.achievement !== undefined && kraUpdate.achievement !== null) {
      updateRowById(TABLES.KRAS.name, TABLES.KRAS.headers, kra.id, { achievement: kraUpdate.achievement });
    }
    (kraUpdate.kpis || []).forEach(function (kpiUpdate) {
      var kpi = kpisById[kpiUpdate.id];
      if (!kpi || kpi.kraId !== kra.id) return; // ignore ids that don't belong to this KRA/goal
      updateRowById(TABLES.KPIS.name, TABLES.KPIS.headers, kpi.id, { achievement: kpiUpdate.achievement });
    });
  });

  return getProgressTrackerData_(employeeId);
}
