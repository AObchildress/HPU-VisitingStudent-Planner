"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import type { Preference, RequestedCourse } from "./course-pdfs";

const PREFERENCES = ["Primary", "Alternative"] as const;
type Selections = Record<Preference, string[]>;
const EMPTY_SELECTIONS: Selections = { Primary: [], Alternative: [] };
const PLAN_KEY = "hpu-course-plan-spring-2027";
const FORM_URL = "/hpu-visiting-student-form.pdf";

function readIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))] : [];
}

function isWaimanaloCampus(campus: string) {
  return campus.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "") === "waimanalomakapuu";
}

type Level = "Undergraduate" | "Graduate";

type Meeting = {
  days: string[];
  begin: string;
  end: string;
};

type Course = {
  id: string;
  level: Level;
  college: string;
  campus: string;
  crn: string;
  code: string;
  title: string;
  meetings: Meeting[];
  method: string;
  term: string;
  credits: number;
  prerequisite: string;
  description: string;
  corequisite: string;
};

type CourseDetail = Pick<Course, "description" | "corequisite">;

const DAY_NAMES: Record<string, string> = {
  M: "Monday",
  T: "Tuesday",
  W: "Wednesday",
  R: "Thursday",
  F: "Friday",
};
const DAYS = ["M", "T", "W", "R", "F"];
const PALETTES = [
  ["#cfe7f0", "#002856"],
  ["#fff0bd", "#624a00"],
  ["#dce8f7", "#002856"],
  ["#edf1ad", "#394000"],
  ["#fee2c7", "#7d3e00"],
];

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === '"' && quoted && input[i + 1] === '"') {
      value += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(value);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function splitDays(value: string) {
  return value
    .split(/[,/\s]+/)
    .map((day) => day.trim().toUpperCase())
    .filter((day) => DAYS.includes(day));
}

function normalizeCourseCode(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function buildCourseDetails(csv: string) {
  const [header, ...rows] = parseCsv(csv);
  const details = new Map<string, CourseDetail>();
  if (!header) return details;
  const index = (name: string) => header.findIndex((cell) => cell.trim() === name);

  rows.forEach((row) => {
    const code = row[index("Course")]?.trim();
    if (!code) return;
    details.set(normalizeCourseCode(code), {
      description: row[index("Description")]?.trim() || "",
      corequisite: row[index("Co-requisite")]?.trim() || "",
    });
  });

  return details;
}

function buildCourses(csv: string, level: Level, details: Map<string, CourseDetail>): Course[] {
  const [header, ...rows] = parseCsv(csv);
  if (!header) return [];
  const index = (name: string) => header.findIndex((cell) => cell.trim() === name);
  const courses = new Map<string, Course>();
  let lastCourseId = "";

  const addMeeting = (course: Course, meeting: Meeting) => {
    const meetingKey = JSON.stringify(meeting);
    if (
      (meeting.days.length || meeting.begin || meeting.end) &&
      !course.meetings.some((item) => JSON.stringify(item) === meetingKey)
    ) {
      course.meetings.push(meeting);
    }
  };

  rows.forEach((row) => {
    const code = row[index("Course")]?.trim() || "";
    const crn = row[index("CRN")]?.trim() || "";
    const title = row[index("Title")]?.trim() || "";
    const meeting: Meeting = {
      days: splitDays(row[index("Meeting Days")] || ""),
      begin: row[index("Begin Time")]?.trim() || "",
      end: row[index("End Time")]?.trim() || "",
    };

    if (!code || !title) {
      const previousCourse = courses.get(lastCourseId);
      if (previousCourse) addMeeting(previousCourse, meeting);
      return;
    }

    const id = `${level}-${crn}-${code}`;
    lastCourseId = id;
    const existing = courses.get(id);

    if (existing) {
      addMeeting(existing, meeting);
      return;
    }

    const detail = details.get(normalizeCourseCode(code));
    courses.set(id, {
      id,
      level,
      college: row[index("College")]?.trim() || "Other",
      campus: row[index("Campus")]?.trim() || "Campus not listed",
      crn,
      code,
      title,
      meetings: meeting.days.length || meeting.begin || meeting.end ? [meeting] : [],
      method:
        level === "Graduate"
          ? row[index("Instructional Method")]?.trim() || "See course listing"
          : "See course listing",
      term:
        level === "Graduate"
          ? row[index("Part of Term")]?.trim() || ""
          : "Spring 2027",
      credits: Number.parseFloat(row[index("Credits")] || "0") || 0,
      prerequisite: row[index("Pre-req?")]?.trim() || "",
      description: detail?.description || "Course description not available in the current catalog.",
      corequisite: detail?.corequisite || "",
    });
  });

  return Array.from(courses.values());
}

function toMinutes(time: string) {
  const match = time.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if (match[3].toUpperCase() === "PM") hour += 12;
  return hour * 60 + Number(match[2]);
}

function meetingsOverlap(a: Meeting, b: Meeting) {
  const startA = toMinutes(a.begin);
  const endA = toMinutes(a.end);
  const startB = toMinutes(b.begin);
  const endB = toMinutes(b.end);
  return (
    startA !== null &&
    endA !== null &&
    startB !== null &&
    endB !== null &&
    a.days.some((day) => b.days.includes(day)) &&
    startA < endB &&
    startB < endA
  );
}

function eightWeekSession(course: Course) {
  if (course.level !== "Graduate") return undefined;
  return course.term.match(/^(8[AB])$|\((8[AB])\)$/i)?.[0].replace(/[()]/g, "").toUpperCase();
}

function overlaps(a: Course, b: Course) {
  const sessionA = eightWeekSession(a);
  const sessionB = eightWeekSession(b);
  if (sessionA && sessionB && sessionA !== sessionB) return false;

  return a.meetings.some((meetingA) =>
    b.meetings.some((meetingB) => meetingsOverlap(meetingA, meetingB)),
  );
}

function formatMeeting(meeting: Meeting) {
  if (!meeting.days.length || !meeting.begin) return "Meeting time not listed";
  return `${meeting.days.map((day) => DAY_NAMES[day]?.slice(0, 3)).join(" · ")} · ${meeting.begin}–${meeting.end}`;
}

async function fetchCsv(path: string) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`Unable to load ${path}`);
  return response.text();
}

export default function Home() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [level, setLevel] = useState<Level>("Undergraduate");
  const [query, setQuery] = useState("");
  const [college, setCollege] = useState("All colleges");
  const [campus, setCampus] = useState("All campuses");
  const [selected, setSelected] = useState<Selections>(EMPTY_SELECTIONS);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [mobileView, setMobileView] = useState<"courses" | "schedule">("courses");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [conflictNotice, setConflictNotice] = useState("");
  const [travelWarningDismissed, setTravelWarningDismissed] = useState(false);

  useEffect(() => {
    let active = true;

    const loadCourses = async () => {
      try {
        const [undergraduate, graduate, courseDetails] = await Promise.all([
          fetchCsv("/api/courses/undergraduate"),
          fetchCsv("/api/courses/graduate"),
          fetchCsv("/course-details.csv"),
        ]);

        if (!active) return;

        const details = buildCourseDetails(courseDetails);
        setCourses([
          ...buildCourses(undergraduate, "Undergraduate", details),
          ...buildCourses(graduate, "Graduate", details),
        ]);
        setLoadError(false);
      } catch {
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadCourses();

    const refreshInterval = window.setInterval(loadCourses, 60_000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadCourses();
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);

    const storageFrame = window.requestAnimationFrame(() => {
      try {
        const saved = JSON.parse(window.localStorage.getItem(PLAN_KEY) || "null");
        const primary = readIds(Array.isArray(saved) ? saved : saved?.Primary);
        setSelected({
          Primary: primary,
          Alternative: readIds(saved?.Alternative).filter((id) => !primary.includes(id)),
        });
      } catch {
        // Keep planning available when browser storage is unavailable.
      } finally {
        setPlanLoaded(true);
      }
    });

    return () => {
      active = false;
      window.clearInterval(refreshInterval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.cancelAnimationFrame(storageFrame);
    };
  }, []);

  useEffect(() => {
    if (!planLoaded) return;
    try {
      window.localStorage.setItem(PLAN_KEY, JSON.stringify(selected));
    } catch {
      // The schedule remains usable for the current session.
    }
  }, [selected, planLoaded]);

  useEffect(() => {
    if (!conflictNotice) return;
    const timeout = window.setTimeout(() => setConflictNotice(""), 8000);
    return () => window.clearTimeout(timeout);
  }, [conflictNotice]);

  const levelCourses = useMemo(
    () => courses.filter((course) => course.level === level),
    [courses, level],
  );
  const colleges = useMemo(
    () => [...new Set(levelCourses.map((course) => course.college))].sort(),
    [levelCourses],
  );
  const campuses = useMemo(
    () => [...new Set(levelCourses.map((course) => course.campus))].sort(),
    [levelCourses],
  );
  const visibleCourses = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return levelCourses.filter(
      (course) =>
        (college === "All colleges" || course.college === college) &&
        (campus === "All campuses" || course.campus === campus) &&
        (!needle ||
          `${course.code} ${course.title} ${course.crn} ${course.college} ${course.description}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [levelCourses, query, college, campus]);
  const courseGroups = useMemo(() => {
    const byId = new Map(courses.map((course) => [course.id, course]));
    const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((course) => course !== undefined);
    return { Primary: resolve(selected.Primary), Alternative: resolve(selected.Alternative) };
  }, [selected, courses]);
  const chosenCourses = courseGroups.Primary;
  const selectionCount = chosenCourses.length + courseGroups.Alternative.length;
  const showPartOfTerm = PREFERENCES.some((preference) =>
    courseGroups[preference].some((course) => course.level === "Graduate"),
  );
  const showTravelWarning = !travelWarningDismissed && PREFERENCES.some((preference) =>
    courseGroups[preference].some((course) => isWaimanaloCampus(course.campus)),
  );
  const conflicts = useMemo(() => {
    const ids = new Set<string>();
    chosenCourses.forEach((course, index) => {
      chosenCourses.slice(index + 1).forEach((other) => {
        if (overlaps(course, other)) {
          ids.add(course.id);
          ids.add(other.id);
        }
      });
    });
    return ids;
  }, [chosenCourses]);
  const totalCredits = chosenCourses.reduce((total, course) => total + course.credits, 0);

  function changeLevel(next: Level) {
    setLevel(next);
    setCollege("All colleges");
    setCampus("All campuses");
  }

  function toggleCourse(course: Course, preference: Preference) {
    const alreadySelected = selected[preference].includes(course.id);
    const next: Selections = {
      Primary: selected.Primary.filter((id) => id !== course.id),
      Alternative: selected.Alternative.filter((id) => id !== course.id),
    };
    if (!alreadySelected) next[preference].push(course.id);
    setSelected(next);
    setDownloadError("");
    if (!alreadySelected && isWaimanaloCampus(course.campus)) setTravelWarningDismissed(false);

    const overlapping = preference === "Primary" && !alreadySelected
      ? chosenCourses.filter((other) => overlaps(course, other))
      : [];
    setConflictNotice(overlapping.length
      ? `${course.code} overlaps with ${overlapping.map((item) => item.code).join(", ")}. Choose a different section or adjust your schedule.`
      : "");
  }

  async function downloadPdf(kind: "form" | "descriptions") {
    const requests: RequestedCourse[] = PREFERENCES.flatMap((preference) =>
      courseGroups[preference].map((course) => ({ ...course, preference })),
    );
    if (!requests.length) return;
    setDownloading(true);
    setDownloadError("");
    try {
      const { createCourseRequestPdf, createCourseDescriptionsPdf } = await import("./course-pdfs");
      let pdf: Uint8Array;
      if (kind === "form") {
        const response = await fetch(FORM_URL);
        if (!response.ok) throw new Error("Form template could not be loaded");
        pdf = await createCourseRequestPdf(await response.arrayBuffer(), requests);
      } else {
        pdf = await createCourseDescriptionsPdf(requests);
      }
      const buffer = new Uint8Array(pdf.byteLength);
      buffer.set(pdf);
      const url = URL.createObjectURL(new Blob([buffer.buffer], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = kind === "form" ? "HPU-Visiting-Student-Form.pdf" : "HPU-Course-Descriptions.pdf";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setDownloadError("The PDF could not be created. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <main>
      <div className="planner-notifications">
      {showTravelWarning && (
        <div className="conflict-notification travel-notification" role="alert">
          <div>
            <strong>Campus travel warning</strong>
            <span>Plan for at least 60 minutes between classes on different campuses when traveling to or from Waimānalo/Makapuʻu.</span>
          </div>
          <button type="button" onClick={() => setTravelWarningDismissed(true)} aria-label="Dismiss campus travel warning">×</button>
        </div>
      )}
      {conflictNotice && (
        <div className="conflict-notification" role="alert" aria-live="assertive">
          <div>
            <strong>Schedule conflict</strong>
            <span>{conflictNotice}</span>
          </div>
          <button onClick={() => setConflictNotice("")} aria-label="Dismiss conflict notification">×</button>
        </div>
      )}
      </div>
      <header className="topbar">
        <a className="brand" href="#top" aria-label="HPU course planner home">
          <Image className="brand-logo" src="/hpu-primary-logo.png" alt="Hawai‘i Pacific University" width={1000} height={350} priority />
          <span className="brand-divider" aria-hidden="true" />
          <span className="planner-identity"><strong>Course Planner</strong><small>International Visiting Students</small></span>
        </a>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><span /> Spring 2027 · Pre-approved courses</div>
        <h1>Build a semester that<br /><em>fits your island life.</em></h1>
        <p>
          Explore courses already approved for visiting students, then add classes to see your week take shape.
        </p>
        <div className="hero-notes">
          <span><b>✓</b> Sourced from HPU’s shared course lists</span>
        </div>
      </section>

      <div className="mobile-switch" aria-label="Choose planner view">
        <button className={mobileView === "courses" ? "active" : ""} onClick={() => setMobileView("courses")}>Courses</button>
        <button className={mobileView === "schedule" ? "active" : ""} onClick={() => setMobileView("schedule")}>My schedule <span>{selectionCount}</span></button>
      </div>

      <section className="planner">
        <div className={`catalog ${mobileView === "schedule" ? "mobile-hidden" : ""}`}>
          <div className="section-heading">
            <div><h2>Find your courses</h2></div>
            <span>{loading ? "Loading…" : `${visibleCourses.length} courses`}</span>
          </div>

          <div className="level-tabs" role="tablist" aria-label="Student level">
            {(["Undergraduate", "Graduate"] as Level[]).map((option) => (
              <button key={option} role="tab" aria-selected={level === option} onClick={() => changeLevel(option)}>
                {option}
              </button>
            ))}
          </div>

          <div className="filters">
            <label className="search-field">
              <span aria-hidden="true">⌕</span>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search course, title, or CRN" />
            </label>
            <label>
              <span className="sr-only">Filter by college</span>
              <select value={college} onChange={(event) => setCollege(event.target.value)}>
                <option>All colleges</option>
                {colleges.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label>
              <span className="sr-only">Filter by campus</span>
              <select value={campus} onChange={(event) => setCampus(event.target.value)}>
                <option>All campuses</option>
                {campuses.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
          </div>

          <div className="course-list" aria-live="polite">
            {loadError && (
              <div className="empty-results"><strong>Course data could not be loaded.</strong><span>Please refresh the page and try again.</span></div>
            )}
            {!loading && !loadError && visibleCourses.length === 0 && (
              <div className="empty-results"><strong>No courses found.</strong><span>Try a different search or filter.</span></div>
            )}
            {visibleCourses.map((course) => {
              const isSelected = PREFERENCES.some((preference) => selected[preference].includes(course.id));
              return (
                <article className={`course-card ${isSelected ? "selected" : ""}`} key={course.id}>
                  <div className="course-topline">
                    <span className="course-code">{course.code}</span>
                    <span className="crn">CRN {course.crn}</span>
                    <span className="credits">{course.credits} {course.credits === 1 ? "credit" : "credits"}</span>
                  </div>
                  <h3>{course.title}</h3>
                  <p className="college">{course.college}</p>
                  <p className="course-description">{course.description}</p>
                  <div className="course-details">
                    {course.meetings.length ? course.meetings.map((meeting, index) => (
                      <span key={`${course.id}-meeting-${index}`}><i aria-hidden="true">◷</i>{formatMeeting(meeting)}</span>
                    )) : <span><i aria-hidden="true">◷</i>Meeting time not listed</span>}
                    <span><i aria-hidden="true">⌖</i>{course.campus}</span>
                    {course.term && course.term !== "Spring 2027" && <span><i aria-hidden="true">◫</i>{course.term}</span>}
                  </div>
                  {course.corequisite && <p className="coreq"><strong>Co-requisite:</strong> {course.corequisite}</p>}
                  {course.prerequisite && <p className="prereq">Prerequisite note: {course.prerequisite}</p>}
                  <div className="course-actions">
                    {PREFERENCES.map((preference) => {
                      const added = selected[preference].includes(course.id);
                      return (
                        <button key={preference} className="add-course" onClick={() => toggleCourse(course, preference)} aria-pressed={added} disabled={!planLoaded}>
                          {added ? `✓ Added to ${preference} Courses` : `Add to ${preference} Courses`}
                        </button>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        <aside className={`schedule-panel ${mobileView === "courses" ? "mobile-hidden" : ""}`}>
          <div className="schedule-card">
            <div className="section-heading schedule-heading">
              <div><h2>Your weekly schedule</h2></div>
              {selectionCount > 0 && <button className="clear" onClick={() => { setSelected(EMPTY_SELECTIONS); setConflictNotice(""); setDownloadError(""); }}>Clear all</button>}
            </div>
            <div className="schedule-summary">
              <span><strong>{chosenCourses.length}</strong> primary</span>
              <span><strong>{totalCredits}</strong> primary credits</span>
              <span><strong>{courseGroups.Alternative.length}</strong> alternative</span>
              {conflicts.size > 0 && <span className="conflict-count"><strong>{conflicts.size}</strong> in conflict</span>}
            </div>

            {chosenCourses.length === 0 ? (
              <div className="empty-schedule">
                <div className="mini-calendar" aria-hidden="true"><span /><span /><span /><span /><span /><span /></div>
                <h3>Your week is wide open</h3>
                <p>Add a primary course to see it on your calendar.</p>
              </div>
            ) : (
              <>
                {conflicts.size > 0 && (
                  <div className="conflict-banner"><strong>Schedule conflict</strong><span>Courses outlined in coral overlap.</span></div>
                )}
                <WeeklyCalendar courses={chosenCourses} conflictIds={conflicts} />
              </>
            )}
            {PREFERENCES.map((preference) => (
              <section className="selected-course-group" key={preference}>
                <h3>{preference} Courses</h3>
                {courseGroups[preference].length ? (
                <div className="selected-courses-table-wrap">
                  <table className="selected-courses-table">
                    <thead>
                      <tr>
                        <th>CRN</th>
                        <th>Course Code</th>
                        <th>Days</th>
                        <th>Times</th>
                        {showPartOfTerm && <th scope="col">Part of Term</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {courseGroups[preference].map((course, index) => (
                        <tr key={course.id}>
                          <td>{course.crn || "—"}</td>
                          <td>
                            <span className="selected-course-code">
                              {preference === "Primary" && <span className="color-dot" style={{ background: PALETTES[index % PALETTES.length][0] }} />}
                              <strong>{course.code}</strong>
                              <button onClick={() => toggleCourse(course, preference)} aria-label={`Remove ${course.code} CRN ${course.crn} from ${preference} Courses`}>×</button>
                            </span>
                          </td>
                          <td>
                            {course.meetings.length ? course.meetings.map((meeting, index) => (
                              <div key={`${course.id}-days-${index}`}>{meeting.days.map((day) => DAY_NAMES[day]?.slice(0, 3)).join(", ") || "TBA"}</div>
                            )) : "TBA"}
                          </td>
                          <td>
                            {course.meetings.length ? course.meetings.map((meeting, index) => (
                              <div key={`${course.id}-times-${index}`}>{meeting.begin && meeting.end ? `${meeting.begin}–${meeting.end}` : "TBA"}</div>
                            )) : "TBA"}
                          </td>
                          {showPartOfTerm && <td>{course.level === "Graduate" && course.term ? course.term : "—"}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                ) : <p>No {preference.toLowerCase()} courses selected.</p>}
              </section>
            ))}
            <div className="schedule-downloads">
              <button className="add-course" disabled={!selectionCount || downloading} onClick={() => void downloadPdf("form")}>Download HPU Visiting Student Form</button>
              <button className="add-course" disabled={!selectionCount || downloading} onClick={() => void downloadPdf("descriptions")}>Download Course Descriptions PDF</button>
            </div>
            {downloading && <p role="status" className="planner-note">Preparing PDF…</p>}
            {downloadError && <p role="alert" className="download-error">{downloadError}</p>}
            <p className="planner-note">This planner does not register you for classes. Course availability and details may change.</p>
          </div>
        </aside>
      </section>

      <footer>
        <div className="footer-brand">
          <Image src="/hpu-primary-white.png" alt="Hawai‘i Pacific University" width={1000} height={350} />
          <p><strong>Course Planner</strong><span>International visiting students · Spring 2027</span></p>
        </div>
      </footer>
    </main>
  );
}

function WeeklyCalendar({ courses, conflictIds }: { courses: Course[]; conflictIds: Set<string> }) {
  const START = 8 * 60;
  const END = 22 * 60;
  const hours = Array.from({ length: 15 }, (_, index) => index + 8);
  return (
    <div className="calendar-shell">
      <div className="calendar-header"><span />{DAYS.map((day) => <strong key={day}>{DAY_NAMES[day].slice(0, 3)}</strong>)}</div>
      <div className="calendar-body" style={{ "--hours": hours.length - 1 } as React.CSSProperties}>
        <div className="time-axis">{hours.map((hour) => <span key={hour} style={{ top: `${((hour * 60 - START) / (END - START)) * 100}%` }}>{hour > 12 ? hour - 12 : hour}{hour >= 12 ? "p" : "a"}</span>)}</div>
        {DAYS.map((day) => {
          const events = courses.flatMap((course, courseIndex) =>
            course.meetings.flatMap((meeting, meetingIndex) => {
              if (!meeting.days.includes(day)) return [];
              const start = toMinutes(meeting.begin);
              const end = toMinutes(meeting.end);
              if (start === null || end === null) return [];
              return [{ course, courseIndex, meeting, meetingIndex, start, end, session: eightWeekSession(course) }];
            }),
          );
          const sessionsByTime = new Map<string, Set<string>>();
          for (const { start, end, session } of events) {
            if (!session) continue;
            const time = `${start}-${end}`;
            const sessions = sessionsByTime.get(time) ?? new Set<string>();
            sessions.add(session);
            sessionsByTime.set(time, sessions);
          }

          return (
            <div className="day-column" key={day}>
              {events.map(({ course, courseIndex, meeting, meetingIndex, start, end, session }) => {
                const split = session && sessionsByTime.get(`${start}-${end}`)?.size === 2;
                const top = ((start - START) / (END - START)) * 100;
                const height = ((end - start) / (END - START)) * 100;
                const [background, color] = PALETTES[courseIndex % PALETTES.length];
                const className = [
                  "calendar-event",
                  session && "calendar-event-session",
                  split && `calendar-event-${session.toLowerCase()}`,
                  conflictIds.has(course.id) && "conflict",
                ].filter(Boolean).join(" ");
                return (
                  <div
                    className={className}
                    key={`${course.id}-${day}-${meetingIndex}`}
                    style={{ top: `${top}%`, height: `${Math.max(height, 4)}%`, background, color }}
                    title={`${course.code}: ${course.title} · ${meeting.begin}–${meeting.end}${session ? ` · ${session}` : ""}`}
                  >
                    <strong>{course.code}</strong>
                    <span>{meeting.begin}</span>
                    {session && <span className="calendar-session-label">{session}</span>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
