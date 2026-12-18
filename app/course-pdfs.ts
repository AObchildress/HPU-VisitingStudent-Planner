import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

export type Preference = "Primary" | "Alternative";

export type RequestedCourse = {
  preference: Preference;
  crn: string;
  code: string;
  title: string;
  credits: number;
  description: string;
};

const ink = rgb(0.08, 0.21, 0.32);
const accent = rgb(0.01, 0.4, 0.52);

function printable(text: string, font: PDFFont) {
  return Array.from(text.normalize("NFC"), (character) => {
    if (/\s/u.test(character)) return " ";
    try {
      font.encodeText(character);
      return character;
    } catch {
      if (character === "ʻ" || character === "ʼ") return "’";
      return (character.normalize("NFD").replace(/\p{M}/gu, "").match(/^[ -~]$/) || ["?"])[0];
    }
  }).join("");
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of printable(text, font).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of word) {
      if (line && font.widthOfTextAtSize(line + character, size) > width) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

async function report(pdf: PDFDocument, title: string) {
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([612, 792]);
  let y = 0;

  function header() {
    page.drawText(title, { x: 44, y: 737, size: 18, font: bold, color: ink });
    page.drawText("Hawai'i Pacific University | Spring 2027", {
      x: 44, y: 715, size: 10, font: regular, color: accent,
    });
    page.drawLine({ start: { x: 44, y: 704 }, end: { x: 568, y: 704 }, color: accent });
    y = 682;
  }

  function reserve(height: number) {
    if (y - height >= 46) return;
    page = pdf.addPage([612, 792]);
    header();
  }

  function paragraph(text: string, size: number, heading = false) {
    const font = heading ? bold : regular;
    for (const line of wrap(text, font, size, 524)) {
      reserve(size + 4);
      page.drawText(line, { x: 44, y, size, font, color: heading ? accent : ink });
      y -= size + 4;
    }
    y -= heading ? 3 : 13;
  }

  header();
  return { paragraph, reserve };
}

export async function createCourseRequestPdf(template: ArrayBuffer, courses: RequestedCourse[]) {
  const pdf = await PDFDocument.load(template);
  const form = pdf.getForm();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  courses.slice(0, 10).forEach((course, index) => {
    const row = `course_${index + 1}`;
    form.getDropdown(`${row}_action`).select("Add");
    form.getDropdown(`${row}_preference`).select(course.preference);
    for (const [key, value] of Object.entries({
      crn: course.crn, code: course.code, title: course.title, credits: String(course.credits),
    })) {
      const field = form.getTextField(`${row}_${key}`);
      field.setText(printable(value, font));
    }
  });
  form.updateFieldAppearances(font);

  if (courses.length > 10) {
    const extra = await report(pdf, "Visiting Student Course Requests (continued)");
    for (const course of courses.slice(10)) {
      extra.reserve(58);
      extra.paragraph(`Add | ${course.preference} | CRN ${course.crn} | ${course.code} | ${course.credits} credits`, 11, true);
      extra.paragraph(course.title, 11);
    }
  }
  return pdf.save();
}

export async function createCourseDescriptionsPdf(courses: RequestedCourse[]) {
  const pdf = await PDFDocument.create();
  const document = await report(pdf, "Selected Course Descriptions");
  for (const preference of ["Primary", "Alternative"] as const) {
    const group = courses.filter((course) => course.preference === preference);
    if (!group.length) continue;
    document.reserve(76);
    document.paragraph(`${preference} Courses`, 15, true);
    const codes = new Set<string>();
    for (const course of group) {
      if (codes.has(course.code)) continue;
      codes.add(course.code);
      document.reserve(52);
      document.paragraph(course.code, 12, true);
      document.paragraph(course.description, 11);
    }
  }
  return pdf.save();
}
