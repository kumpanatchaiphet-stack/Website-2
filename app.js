(() => {
  "use strict";

  const CSV_PATH = "enrollment.csv";
  const YEARS = [2567, 2568, 2569, 2570];
  const BACHELOR_REGULAR_LEVEL = "ปริญญาตรี หลักสูตรปกติ";

  const state = {
    rawRows: [],
    faculties: [],
    levels: [],
    selectedFaculty: "ALL",
    selectedLevel: "ALL",
    facultyChartYear: "ALL",
    searchQuery: "",
  };

  let yearChartInstance = null;
  let facultyChartInstance = null;

  // Number formatting helpers
  const fmtInt = (n) => new Intl.NumberFormat("th-TH").format(Math.round(n));
  const fmtPct = (n) =>
    new Intl.NumberFormat("th-TH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);

  // Shorten long Thai faculty names slightly for clean Y-axis tick labels while preserving full names in tooltips
  const FACULTY_SHORT_LABELS = {
    "คณะศึกษาศาสตร์และนวัตกรรมการศึกษา": "ศึกษาศาสตร์และนวัตกรรมการศึกษา",
    "คณะวิทยาศาสตร์และเทคโนโลยีสุขภาพ": "วิทยาศาสตร์และเทคโนโลยีสุขภาพ",
    "คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม": "วิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม",
    "คณะบริหารศาสตร์": "บริหารศาสตร์",
    "คณะศิลปศาสตร์": "ศิลปศาสตร์",
    "คณะเทคโนโลยีการเกษตร": "เทคโนโลยีการเกษตร",
  };

  // Custom lightweight plugin to draw bar values neatly
  const barValueLabelPlugin = {
    id: "barValueLabel",
    afterDatasetsDraw(chart) {
      const { ctx, config } = chart;
      const isHorizontal = config.options?.indexAxis === "y";
      const dataset = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      if (!dataset || !meta || meta.hidden) return;

      ctx.save();
      ctx.font = '600 12px "Noto Sans Thai", Tahoma, sans-serif';
      ctx.fillStyle = "#1e293b";

      meta.data.forEach((bar, index) => {
        const value = dataset.data[index];
        if (value === null || value === undefined) return;
        const label = fmtInt(value);

        if (isHorizontal) {
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(label, bar.x + 8, bar.y);
        } else {
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillText(label, bar.x, bar.y - 6);
        }
      });

      ctx.restore();
    },
  };

  // DOM elements
  const dom = {
    dataMeta: document.getElementById("dataMeta"),
    facultyFilter: document.getElementById("facultyFilter"),
    levelFilter: document.getElementById("levelFilter"),
    filterSummary: document.getElementById("filterSummary"),
    resetFilters: document.getElementById("resetFilters"),
    errorBanner: document.getElementById("errorBanner"),

    kpiTotalStudents: document.getElementById("kpiTotalStudents"),
    kpiTotalSub: document.getElementById("kpiTotalSub"),
    kpi2569Students: document.getElementById("kpi2569Students"),
    kpi2569Sub: document.getElementById("kpi2569Sub"),
    kpiYoYChange: document.getElementById("kpiYoYChange"),
    kpiYoYSub: document.getElementById("kpiYoYSub"),
    kpiBachelorRatio: document.getElementById("kpiBachelorRatio"),
    kpiBachelorSub: document.getElementById("kpiBachelorSub"),

    yearChartCanvas: document.getElementById("yearChart"),
    facultyChartCanvas: document.getElementById("facultyChart"),
    facultyChartSubtitle: document.getElementById("facultyChartSubtitle"),
    facultyYearScope: document.getElementById("facultyYearScope"),

    programSearch: document.getElementById("programSearch"),
    tableCount: document.getElementById("tableCount"),
    dataTableBody: document.getElementById("dataTableBody"),
  };

  function showError(message) {
    dom.errorBanner.textContent = message;
    dom.errorBanner.hidden = false;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function loadData() {
    if (typeof Papa === "undefined" || typeof Chart === "undefined") {
      showError(
        "ไม่สามารถโหลดไลบรารี PapaParse หรือ Chart.js จาก CDN ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วรีเฟรชหน้าเว็บ"
      );
      return;
    }

    Chart.defaults.font.family = '"Noto Sans Thai", Tahoma, sans-serif';
    Chart.defaults.color = "#475569";

    Papa.parse(CSV_PATH, {
      download: true,
      header: true,
      skipEmptyLines: true,
      complete(results) {
        if (results.errors && results.errors.length > 0 && results.data.length === 0) {
          showError(`ไม่สามารถอ่านไฟล์ ${CSV_PATH} ได้: ${results.errors[0].message}`);
          return;
        }

        state.rawRows = results.data
          .map((row) => ({
            academic_year: parseInt(String(row.academic_year || "").trim(), 10),
            as_of_date: String(row.as_of_date || "").trim(),
            faculty: String(row.faculty || "").trim(),
            level: String(row.level || "").trim(),
            session: String(row.session || "").trim(),
            program: String(row.program || "").trim(),
            students: parseInt(String(row.students || "0").trim(), 10) || 0,
          }))
          .filter((r) => !Number.isNaN(r.academic_year) && r.faculty);

        if (state.rawRows.length === 0) {
          showError(`ไม่พบข้อมูลในไฟล์ ${CSV_PATH}`);
          return;
        }

        // Collect unique faculties and levels sorted by total students desc
        state.faculties = getUniqueSortedByStudents(state.rawRows, "faculty");
        state.levels = getUniqueSortedByStudents(state.rawRows, "level");

        populateFilters();
        bindEvents();

        dom.dataMeta.textContent = `${fmtInt(state.rawRows.length)} รายการ • ${state.faculties.length} คณะ • ${state.levels.length} ระดับการศึกษา`;
        renderAll();
      },
      error(err) {
        showError(
          `โหลดไฟล์ ${CSV_PATH} ไม่สำเร็จ (${err.message || err}) กรุณาเปิดผ่านเว็บเซิร์ฟเวอร์ในเครื่อง เช่น http://localhost`
        );
      },
    });
  }

  function getUniqueSortedByStudents(rows, key) {
    const totals = new Map();
    for (const r of rows) {
      totals.set(r[key], (totals.get(r[key]) || 0) + r.students);
    }
    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }

  function populateFilters() {
    dom.facultyFilter.innerHTML = `<option value="ALL">ทุกคณะ (${state.faculties.length} คณะ)</option>`;
    for (const fac of state.faculties) {
      const opt = document.createElement("option");
      opt.value = fac;
      opt.textContent = fac;
      dom.facultyFilter.appendChild(opt);
    }

    dom.levelFilter.innerHTML = `<option value="ALL">ทุกระดับการศึกษา (${state.levels.length} ระดับ)</option>`;
    for (const lvl of state.levels) {
      const opt = document.createElement("option");
      opt.value = lvl;
      opt.textContent = lvl;
      dom.levelFilter.appendChild(opt);
    }
  }

  function bindEvents() {
    dom.facultyFilter.addEventListener("change", (e) => {
      state.selectedFaculty = e.target.value;
      renderAll();
    });

    dom.levelFilter.addEventListener("change", (e) => {
      state.selectedLevel = e.target.value;
      renderAll();
    });

    dom.resetFilters.addEventListener("click", () => {
      state.selectedFaculty = "ALL";
      state.selectedLevel = "ALL";
      state.facultyChartYear = "ALL";
      state.searchQuery = "";
      dom.facultyFilter.value = "ALL";
      dom.levelFilter.value = "ALL";
      dom.programSearch.value = "";
      syncScopeButtons();
      renderAll();
    });

    dom.facultyYearScope.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.facultyChartYear = btn.dataset.year;
      syncScopeButtons();
      renderFacultyChart(getFilteredRows());
    });

    dom.programSearch.addEventListener("input", (e) => {
      state.searchQuery = e.target.value.trim().toLowerCase();
      renderTable(getFilteredRows());
    });
  }

  function syncScopeButtons() {
    const buttons = dom.facultyYearScope.querySelectorAll(".seg-btn");
    buttons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.year === state.facultyChartYear);
    });
  }

  function getFilteredRows() {
    return state.rawRows.filter((row) => {
      const matchFaculty =
        state.selectedFaculty === "ALL" || row.faculty === state.selectedFaculty;
      const matchLevel =
        state.selectedLevel === "ALL" || row.level === state.selectedLevel;
      return matchFaculty && matchLevel;
    });
  }

  function renderAll() {
    const filtered = getFilteredRows();
    updateFilterStatus(filtered);
    renderKPIs(filtered);
    renderYearChart(filtered);
    renderFacultyChart(filtered);
    renderTable(filtered);
  }

  function updateFilterStatus(filtered) {
    const isFiltered =
      state.selectedFaculty !== "ALL" ||
      state.selectedLevel !== "ALL" ||
      state.facultyChartYear !== "ALL" ||
      state.searchQuery !== "";

    dom.resetFilters.disabled = !isFiltered;

    if (state.selectedFaculty === "ALL" && state.selectedLevel === "ALL") {
      dom.filterSummary.textContent = `แสดงข้อมูลทั้งหมด (${fmtInt(filtered.length)} แถว)`;
    } else {
      dom.filterSummary.textContent = `กรองแล้วคงเหลือ ${fmtInt(filtered.length)} จาก ${fmtInt(state.rawRows.length)} แถว`;
    }
  }

  function renderKPIs(rows) {
    const totalStudents = rows.reduce((sum, r) => sum + r.students, 0);
    const y2568 = rows
      .filter((r) => r.academic_year === 2568)
      .reduce((sum, r) => sum + r.students, 0);
    const y2569 = rows
      .filter((r) => r.academic_year === 2569)
      .reduce((sum, r) => sum + r.students, 0);
    const y2569BachelorRegular = rows
      .filter(
        (r) =>
          r.academic_year === 2569 && r.level === BACHELOR_REGULAR_LEVEL
      )
      .reduce((sum, r) => sum + r.students, 0);

    // KPI 1: Total students
    dom.kpiTotalStudents.textContent = `${fmtInt(totalStudents)} คน`;
    dom.kpiTotalSub.textContent = `จากข้อมูล ${fmtInt(rows.length)} รายการสาขาวิชา`;

    // KPI 2: 2569 students
    dom.kpi2569Students.textContent = `${fmtInt(y2569)} คน`;
    const share2569 = totalStudents > 0 ? (y2569 / totalStudents) * 100 : 0;
    dom.kpi2569Sub.textContent =
      totalStudents > 0
        ? `คิดเป็น ${fmtPct(share2569)}% ของยอดรวมทุกปี`
        : "ไม่มีข้อมูลในปีการศึกษา 2569";

    // KPI 3: YoY % change 2568 -> 2569
    dom.kpiYoYChange.classList.remove("trend-up", "trend-down", "trend-neutral");
    if (y2568 > 0) {
      const diff = y2569 - y2568;
      const pct = (diff / y2568) * 100;
      const sign = pct > 0 ? "+" : "";
      const diffSign = diff > 0 ? "+" : "";
      dom.kpiYoYChange.textContent = `${sign}${fmtPct(pct)}%`;
      dom.kpiYoYChange.classList.add(
        pct > 0 ? "trend-up" : pct < 0 ? "trend-down" : "trend-neutral"
      );
      dom.kpiYoYSub.textContent = `${diffSign}${fmtInt(diff)} คน (ปี 2568: ${fmtInt(y2568)} คน)`;
    } else if (y2569 > 0) {
      dom.kpiYoYChange.textContent = "ใหม่";
      dom.kpiYoYChange.classList.add("trend-up");
      dom.kpiYoYSub.textContent = `ปี 2568 มี 0 คน → ปี 2569 มี ${fmtInt(y2569)} คน`;
    } else {
      dom.kpiYoYChange.textContent = "—";
      dom.kpiYoYChange.classList.add("trend-neutral");
      dom.kpiYoYSub.textContent = "ไม่มีข้อมูลปี 2568 และ 2569";
    }

    // KPI 4: Bachelor regular ratio in 2569
    if (y2569 > 0) {
      const ratio = (y2569BachelorRegular / y2569) * 100;
      dom.kpiBachelorRatio.textContent = `${fmtPct(ratio)}%`;
      dom.kpiBachelorSub.textContent = `${fmtInt(y2569BachelorRegular)} จาก ${fmtInt(y2569)} คน (ปี 2569)`;
    } else {
      dom.kpiBachelorRatio.textContent = "—";
      dom.kpiBachelorSub.textContent = "ไม่มีข้อมูลผู้รายงานตัวปี 2569";
    }
  }

  function renderYearChart(rows) {
    const totalsByYear = YEARS.map((yr) =>
      rows
        .filter((r) => r.academic_year === yr)
        .reduce((sum, r) => sum + r.students, 0)
    );

    const maxVal = Math.max(...totalsByYear, 10);
    const labels = YEARS.map((yr) => (yr === 2570 ? `ปี ${yr}*` : `ปี ${yr}`));

    const barColors = YEARS.map((yr) => {
      if (yr === 2569) return "#6a3fd4";
      if (yr === 2570) return "#f59e0b";
      return "#a78bfa";
    });

    const hoverColors = YEARS.map((yr) => {
      if (yr === 2569) return "#542bb8";
      if (yr === 2570) return "#d97706";
      return "#8b5cf6";
    });

    const chartData = {
      labels,
      datasets: [
        {
          label: "ผู้รายงานตัว (คน)",
          data: totalsByYear,
          backgroundColor: barColors,
          hoverBackgroundColor: hoverColors,
          borderRadius: 8,
          maxBarThickness: 58,
        },
      ],
    };

    const chartOptions = {
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: { top: 26, right: 12, left: 4, bottom: 0 },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          padding: 12,
          cornerRadius: 8,
          callbacks: {
            title(items) {
              const idx = items[0].dataIndex;
              const yr = YEARS[idx];
              return yr === 2570
                ? `ปีการศึกษา ${yr} (ข้อมูล ณ 4 ธ.ค. 2569)`
                : `ปีการศึกษา ${yr}`;
            },
            label(ctx) {
              const val = ctx.parsed.y;
              const total = totalsByYear.reduce((a, b) => a + b, 0);
              const pct = total > 0 ? (val / total) * 100 : 0;
              return `ผู้รายงานตัว: ${fmtInt(val)} คน (${fmtPct(pct)}% ของยอดรวม)`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: "#e2e8f0" },
          ticks: {
            font: { size: 13, weight: 600 },
            color: "#334155",
          },
        },
        y: {
          beginAtZero: true,
          suggestedMax: Math.ceil(maxVal * 1.15),
          grid: { color: "#f1f5f9" },
          border: { display: false },
          ticks: {
            callback: (v) => fmtInt(v),
            font: { size: 12 },
          },
        },
      },
    };

    if (yearChartInstance) {
      yearChartInstance.data = chartData;
      yearChartInstance.options = chartOptions;
      yearChartInstance.update();
    } else {
      yearChartInstance = new Chart(dom.yearChartCanvas, {
        type: "bar",
        data: chartData,
        options: chartOptions,
        plugins: [barValueLabelPlugin],
      });
    }
  }

  function renderFacultyChart(rows) {
    const scopeYear = state.facultyChartYear;
    const scopedRows =
      scopeYear === "ALL"
        ? rows
        : rows.filter((r) => r.academic_year === parseInt(scopeYear, 10));

    dom.facultyChartSubtitle.textContent =
      scopeYear === "ALL"
        ? "เรียงลำดับจากมากไปน้อย (รวมทุกปีการศึกษา 2567–2570)"
        : `เรียงลำดับจากมากไปน้อย (เฉพาะปีการศึกษา ${scopeYear})`;

    // Aggregate per faculty + per-year breakdown for rich tooltip
    const facultyStats = new Map();
    const visibleFaculties =
      state.selectedFaculty === "ALL"
        ? state.faculties
        : [state.selectedFaculty];

    for (const fac of visibleFaculties) {
      facultyStats.set(fac, {
        faculty: fac,
        total: 0,
        byYear: { 2567: 0, 2568: 0, 2569: 0, 2570: 0 },
      });
    }

    for (const r of scopedRows) {
      const entry = facultyStats.get(r.faculty);
      if (entry) {
        entry.total += r.students;
      }
    }

    // Always fill byYear from filtered rows (all years) for tooltip context
    for (const r of rows) {
      const entry = facultyStats.get(r.faculty);
      if (entry && entry.byYear[r.academic_year] !== undefined) {
        entry.byYear[r.academic_year] += r.students;
      }
    }

    const sorted = Array.from(facultyStats.values()).sort(
      (a, b) => b.total - a.total
    );

    const grandTotal = sorted.reduce((sum, item) => sum + item.total, 0);
    const maxVal = Math.max(...sorted.map((s) => s.total), 10);

    const labels = sorted.map(
      (item) => FACULTY_SHORT_LABELS[item.faculty] || item.faculty
    );
    const values = sorted.map((item) => item.total);

    const palette = [
      "#6a3fd4",
      "#7c54dd",
      "#8e6be6",
      "#a083ee",
      "#b39bf4",
      "#c5b4f9",
    ];
    const barColors = sorted.map((_, idx) => palette[idx % palette.length]);

    const chartData = {
      labels,
      datasets: [
        {
          label: "ผู้รายงานตัว (คน)",
          data: values,
          backgroundColor: barColors,
          hoverBackgroundColor: "#542bb8",
          borderRadius: 7,
          maxBarThickness: 34,
        },
      ],
    };

    const chartOptions = {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: { top: 4, right: 54, left: 4, bottom: 0 },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          padding: 12,
          cornerRadius: 8,
          callbacks: {
            title(items) {
              return sorted[items[0].dataIndex].faculty;
            },
            label(ctx) {
              const item = sorted[ctx.dataIndex];
              const pct = grandTotal > 0 ? (item.total / grandTotal) * 100 : 0;
              const scopeText =
                scopeYear === "ALL" ? "รวมทุกปี" : `ปี ${scopeYear}`;
              return `${scopeText}: ${fmtInt(item.total)} คน (${fmtPct(pct)}%)`;
            },
            afterLabel(ctx) {
              const byYear = sorted[ctx.dataIndex].byYear;
              return `แยกปี: 2567 (${fmtInt(byYear[2567])}) • 2568 (${fmtInt(byYear[2568])}) • 2569 (${fmtInt(byYear[2569])}) • 2570 (${fmtInt(byYear[2570])})`;
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          suggestedMax: Math.ceil(maxVal * 1.16),
          grid: { color: "#f1f5f9" },
          border: { display: false },
          ticks: {
            callback: (v) => fmtInt(v),
            font: { size: 12 },
          },
        },
        y: {
          grid: { display: false },
          border: { color: "#e2e8f0" },
          ticks: {
            font: { size: 12, weight: 500 },
            color: "#1e293b",
          },
        },
      },
    };

    if (facultyChartInstance) {
      facultyChartInstance.data = chartData;
      facultyChartInstance.options = chartOptions;
      facultyChartInstance.update();
    } else {
      facultyChartInstance = new Chart(dom.facultyChartCanvas, {
        type: "bar",
        data: chartData,
        options: chartOptions,
        plugins: [barValueLabelPlugin],
      });
    }
  }

  function renderTable(rows) {
    const q = state.searchQuery;
    const matched = q
      ? rows.filter(
          (r) =>
            r.program.toLowerCase().includes(q) ||
            r.faculty.toLowerCase().includes(q) ||
            r.level.toLowerCase().includes(q) ||
            String(r.academic_year).includes(q)
        )
      : rows;

    const sorted = [...matched].sort((a, b) => {
      if (b.academic_year !== a.academic_year) {
        return b.academic_year - a.academic_year;
      }
      return b.students - a.students;
    });

    const sumStudents = sorted.reduce((sum, r) => sum + r.students, 0);
    dom.tableCount.textContent = `แสดง ${fmtInt(sorted.length)} รายการ (รวม ${fmtInt(sumStudents)} คน)`;

    if (sorted.length === 0) {
      dom.dataTableBody.innerHTML =
        '<tr><td colspan="6" class="empty-cell">ไม่พบข้อมูลที่ตรงกับเงื่อนไขที่เลือก</td></tr>';
      return;
    }

    const html = sorted
      .map((r) => {
        let sessionBadge = '<span class="badge-session badge-empty">—</span>';
        if (r.session === "ปกติ") {
          sessionBadge = '<span class="badge-session badge-regular">ปกติ</span>';
        } else if (r.session === "พิเศษ") {
          sessionBadge = '<span class="badge-session badge-special">พิเศษ</span>';
        }

        return `<tr>
          <td class="col-center">${escapeHtml(r.academic_year)}</td>
          <td>${escapeHtml(r.faculty)}</td>
          <td>${escapeHtml(r.level)}</td>
          <td class="col-center">${sessionBadge}</td>
          <td>${escapeHtml(r.program)}</td>
          <td class="col-right num-strong">${fmtInt(r.students)}</td>
        </tr>`;
      })
      .join("");

    dom.dataTableBody.innerHTML = html;
  }

  document.addEventListener("DOMContentLoaded", loadData);
})();
