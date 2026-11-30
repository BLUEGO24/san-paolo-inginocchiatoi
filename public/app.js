(() => {
  const STORAGE_USER_KEY = 'san_paolo_volunteer_name';

  const DAY_NAMES = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
  const MONTH_SHORT = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

  const TIME_PERIODS = [
    {
      label: 'Mattina (9:30 – 12:30)',
      slots: [
        { start: '09:30', end: '10:30' },
        { start: '10:30', end: '11:30' },
        { start: '11:30', end: '12:30' },
      ],
    },
    {
      label: 'Pomeriggio (15:30 – 19:30)',
      slots: [
        { start: '15:30', end: '16:30' },
        { start: '16:30', end: '17:30' },
        { start: '17:30', end: '18:30' },
        { start: '18:30', end: '19:30' },
      ],
    },
  ];

  const VIEW_TITLES = {
    calendar: 'Calendario turni',
    map: 'Mappa inginocchiatoi',
    volunteers: 'Elenco volontari',
    materials: 'Materiale e attrezzi',
  };

  let state = {
    volunteers: ['Chicca', 'Franco', 'Gaetano', 'Giampiero', 'Giovanni'],
    bookings: {},
    benches: [],
    materials: [],
  };

  let currentUser = localStorage.getItem(STORAGE_USER_KEY) || '';
  let activeView = 'calendar';
  let weekMonday = getMondayOfWeek(new Date());
  let toastTimer = null;

  // DOM elements
  const loginScreen = document.getElementById('login-screen');
  const loginChips = document.getElementById('login-chips');
  const loginForm = document.getElementById('login-form');
  const loginNameInput = document.getElementById('login-name-input');
  const appShell = document.getElementById('app-shell');
  const currentUserNameEl = document.getElementById('current-user-name');
  const headerPageLabel = document.getElementById('header-page-label');
  const userPillBtn = document.getElementById('user-pill-btn');

  const weekPrevBtn = document.getElementById('week-prev');
  const weekNextBtn = document.getElementById('week-next');
  const weekTodayBtn = document.getElementById('week-today');
  const weekRangeLabel = document.getElementById('week-range-label');
  const myWeekCountEl = document.getElementById('my-week-count');
  const calendarGrid = document.getElementById('calendar-grid');

  const statTotalEl = document.getElementById('stat-total');
  const statDoneEl = document.getElementById('stat-done');
  const statRemainingEl = document.getElementById('stat-remaining');
  const progressBarFill = document.getElementById('progress-bar-fill');
  const progressPercentEl = document.getElementById('progress-percent');
  const benchesTbody = document.getElementById('benches-tbody');
  const benchesTfoot = document.getElementById('benches-tfoot');

  const addVolunteerForm = document.getElementById('add-volunteer-form');
  const newVolunteerInput = document.getElementById('new-volunteer-input');
  const volunteersCountEl = document.getElementById('volunteers-count');
  const volunteersListEl = document.getElementById('volunteers-list');

  const addMaterialForm = document.getElementById('add-material-form');
  const newMaterialName = document.getElementById('new-material-name');
  const newMaterialOwner = document.getElementById('new-material-owner');
  const materialsCountEl = document.getElementById('materials-count');
  const materialsListEl = document.getElementById('materials-list');

  const switchDialog = document.getElementById('switch-user-dialog');
  const dialogCurrentUser = document.getElementById('dialog-current-user');
  const dialogCancel = document.getElementById('dialog-cancel');
  const dialogLogout = document.getElementById('dialog-logout');
  const toastEl = document.getElementById('toast');

  // Date helpers
  function getMondayOfWeek(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
    const diff = day === 0 ? 1 : 1 - day; // If Sunday, show upcoming Monday
    d.setDate(d.getDate() + diff);
    return d;
  }

  function addDays(date, days) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + days);
    return d;
  }

  function formatDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function sameName(a, b) {
    return (a || '').trim().toLocaleLowerCase('it-IT') === (b || '').trim().toLocaleLowerCase('it-IT');
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 2200);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Errore di comunicazione col server');
    }
    if (data.state) {
      applyState(data.state);
    }
    return data;
  }

  function applyState(nextState) {
    state = nextState;
    renderLoginChips();
    if (currentUser) {
      renderAll();
    }
  }

  // Authentication
  async function loginAs(rawName) {
    const trimmed = (rawName || '').trim();
    if (!trimmed) return;
    try {
      const data = await api('/api/volunteers', {
        method: 'POST',
        body: JSON.stringify({ name: trimmed }),
      });
      currentUser = data.volunteer || trimmed;
    } catch {
      currentUser = trimmed;
    }
    localStorage.setItem(STORAGE_USER_KEY, currentUser);
    enterApp();
  }

  function enterApp() {
    currentUserNameEl.textContent = currentUser;
    loginScreen.classList.add('hidden');
    appShell.classList.remove('hidden');
    renderAll();
  }

  function showLogin() {
    appShell.classList.add('hidden');
    loginScreen.classList.remove('hidden');
    loginNameInput.value = '';
    renderLoginChips();
  }

  function renderLoginChips() {
    loginChips.innerHTML = '';
    (state.volunteers || []).forEach((name) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'login-chip';
      btn.textContent = name;
      btn.addEventListener('click', () => loginAs(name));
      loginChips.appendChild(btn);
    });
  }

  // Navigation
  function switchView(viewName) {
    activeView = viewName;
    headerPageLabel.textContent = VIEW_TITLES[viewName] || '';
    document.querySelectorAll('.view').forEach((el) => {
      el.classList.toggle('active', el.id === `view-${viewName}`);
    });
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
  }

  // =========================================================
  // RENDER: CALENDARIO (6 giorni Lun-Sab, 9:30-12:30 / 15:30-19:30)
  // =========================================================
  function renderCalendar() {
    const days = Array.from({ length: 6 }, (_, i) => addDays(weekMonday, i));
    const first = days[0];
    const last = days[5];
    const todayKey = formatDateKey(new Date());

    if (first.getMonth() === last.getMonth()) {
      weekRangeLabel.textContent = `${first.getDate()}–${last.getDate()} ${MONTH_SHORT[first.getMonth()]} ${first.getFullYear()}`;
    } else {
      weekRangeLabel.textContent = `${first.getDate()} ${MONTH_SHORT[first.getMonth()]} – ${last.getDate()} ${MONTH_SHORT[last.getMonth()]} ${last.getFullYear()}`;
    }

    let myCountThisWeek = 0;
    const frag = document.createDocumentFragment();

    // Header row
    const corner = document.createElement('div');
    corner.className = 'cal-corner';
    corner.textContent = 'Ora';
    frag.appendChild(corner);

    days.forEach((d, idx) => {
      const dateKey = formatDateKey(d);
      const cell = document.createElement('div');
      cell.className = 'cal-day-header' + (dateKey === todayKey ? ' is-today' : '');
      cell.innerHTML = `
        <span class="cal-day-name">${DAY_NAMES[idx]}</span>
        <span class="cal-day-num">${d.getDate()}</span>
      `;
      frag.appendChild(cell);
    });

    // Period rows
    TIME_PERIODS.forEach((period) => {
      const banner = document.createElement('div');
      banner.className = 'cal-period-banner';
      banner.textContent = period.label;
      frag.appendChild(banner);

      period.slots.forEach((slot) => {
        const timeCell = document.createElement('div');
        timeCell.className = 'cal-time-cell';
        timeCell.innerHTML = `<span>${slot.start}</span><span class="cal-time-end">${slot.end}</span>`;
        frag.appendChild(timeCell);

        days.forEach((d) => {
          const dateKey = formatDateKey(d);
          const slotKey = `${dateKey}|${slot.start}`;
          const bookedList = Array.isArray(state.bookings[slotKey]) ? state.bookings[slotKey] : [];
          const isMine = bookedList.some((v) => sameName(v, currentUser));
          if (isMine) myCountThisWeek++;

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cal-slot' + (isMine ? ' is-mine' : '');
          btn.setAttribute(
            'aria-label',
            `${DAY_NAMES[d.getDay() - 1]} ${d.getDate()} ${slot.start}-${slot.end}: ${bookedList.length ? bookedList.join(', ') : 'libero'}`
          );

          if (bookedList.length === 0) {
            const plus = document.createElement('span');
            plus.className = 'slot-empty-plus';
            plus.textContent = '+';
            btn.appendChild(plus);
          } else {
            bookedList.forEach((vol) => {
              const badge = document.createElement('span');
              badge.className = 'slot-badge' + (sameName(vol, currentUser) ? ' is-me' : '');
              badge.textContent = vol;
              btn.appendChild(badge);
            });
          }

          btn.addEventListener('click', () => toggleBooking(slotKey));
          frag.appendChild(btn);
        });
      });
    });

    calendarGrid.innerHTML = '';
    calendarGrid.appendChild(frag);
    myWeekCountEl.textContent = myCountThisWeek
      ? `Tuoi turni: ${myCountThisWeek}`
      : 'Nessun tuo turno';
  }

  async function toggleBooking(slotKey) {
    try {
      const res = await api('/api/bookings/toggle', {
        method: 'POST',
        body: JSON.stringify({ slotKey, volunteer: currentUser }),
      });
      showToast(res.booked ? 'Turno prenotato!' : 'Prenotazione rimossa');
    } catch (err) {
      showToast(err.message);
    }
  }

  // =========================================================
  // RENDER: MAPPA INGINOCCHIATOI
  // =========================================================
  function renderMap() {
    const benches = state.benches || [];
    if (!benches.length) return;

    // Group by zone preserving original order
    const zones = [];
    const zoneMap = new Map();
    benches.forEach((b) => {
      if (!zoneMap.has(b.zone)) {
        const group = { zone: b.zone, rows: [], totalKneelers: 0 };
        zoneMap.set(b.zone, group);
        zones.push(group);
      }
      const group = zoneMap.get(b.zone);
      group.rows.push(b);
      group.totalKneelers += b.quantity * b.kneelersPerBench;
    });

    let grandTotalBenches = 0;
    let grandTotalDoneBenches = 0;
    let grandTotalKneelers = 0;
    let grandDoneKneelers = 0;
    let grandResidualKneelers = 0;

    const tbodyFrag = document.createDocumentFragment();

    zones.forEach((group) => {
      group.rows.forEach((row, idx) => {
        const totIng = row.quantity * row.kneelersPerBench;
        const doneKneelers = row.done * row.kneelersPerBench;
        const residual = Math.max(0, totIng - doneKneelers);

        grandTotalBenches += row.quantity;
        grandTotalDoneBenches += row.done;
        grandTotalKneelers += totIng;
        grandDoneKneelers += doneKneelers;
        grandResidualKneelers += residual;

        const tr = document.createElement('tr');
        if (row.done >= row.quantity && row.quantity > 0) {
          tr.className = 'row-complete';
        }

        if (idx === 0) {
          const tdZone = document.createElement('td');
          tdZone.className = 'zone-cell';
          tdZone.rowSpan = group.rows.length;
          tdZone.textContent = group.zone;
          tr.appendChild(tdZone);

          const tdZoneTot = document.createElement('td');
          tdZoneTot.className = 'zone-total-cell';
          tdZoneTot.rowSpan = group.rows.length;
          tdZoneTot.textContent = String(group.totalKneelers);
          tr.appendChild(tdZoneTot);
        }

        const tdType = document.createElement('td');
        tdType.className = 'type-cell';
        tdType.textContent = row.type;
        tr.appendChild(tdType);

        const tdQty = document.createElement('td');
        tdQty.textContent = String(row.quantity);
        tr.appendChild(tdQty);

        const tdIng = document.createElement('td');
        tdIng.textContent = String(row.kneelersPerBench);
        tr.appendChild(tdIng);

        const tdTotIng = document.createElement('td');
        tdTotIng.textContent = String(totIng);
        tr.appendChild(tdTotIng);

        // Colonna FATTO (con - e +)
        const tdDone = document.createElement('td');
        const stepper = document.createElement('div');
        stepper.className = 'stepper';

        const minusBtn = document.createElement('button');
        minusBtn.type = 'button';
        minusBtn.className = 'step-btn step-minus';
        minusBtn.textContent = '−';
        minusBtn.disabled = row.done <= 0;
        minusBtn.setAttribute('aria-label', `Riduci banchi fatti per ${row.zone} ${row.type}`);
        minusBtn.addEventListener('click', () => adjustBench(row.id, -1));

        const valSpan = document.createElement('span');
        valSpan.className = 'step-val';
        valSpan.textContent = String(row.done);

        const plusBtn = document.createElement('button');
        plusBtn.type = 'button';
        plusBtn.className = 'step-btn step-plus';
        plusBtn.textContent = '+';
        plusBtn.disabled = row.done >= row.quantity;
        plusBtn.setAttribute('aria-label', `Aumenta banchi fatti per ${row.zone} ${row.type}`);
        plusBtn.addEventListener('click', () => adjustBench(row.id, 1));

        stepper.append(minusBtn, valSpan, plusBtn);
        tdDone.appendChild(stepper);
        tr.appendChild(tdDone);

        // Colonna RESIDUO
        const tdRes = document.createElement('td');
        tdRes.className = 'res-cell' + (residual === 0 ? ' is-zero' : '');
        tdRes.textContent = String(residual);
        tr.appendChild(tdRes);

        tbodyFrag.appendChild(tr);
      });
    });

    benchesTbody.innerHTML = '';
    benchesTbody.appendChild(tbodyFrag);

    benchesTfoot.innerHTML = `
      <tr>
        <td>TOTALI</td>
        <td>${grandTotalKneelers}</td>
        <td></td>
        <td>${grandTotalBenches}</td>
        <td></td>
        <td>${grandTotalKneelers}</td>
        <td>${grandTotalDoneBenches}</td>
        <td class="res-cell ${grandResidualKneelers === 0 ? 'is-zero' : ''}">${grandResidualKneelers}</td>
      </tr>
    `;

    // Update top progress card
    statTotalEl.textContent = String(grandTotalKneelers);
    statDoneEl.textContent = String(grandDoneKneelers);
    statRemainingEl.textContent = String(grandResidualKneelers);
    const pct = grandTotalKneelers > 0
      ? Math.round((grandDoneKneelers / grandTotalKneelers) * 100)
      : 0;
    progressBarFill.style.width = `${pct}%`;
    progressPercentEl.textContent = `${pct}% completato (${grandTotalDoneBenches}/${grandTotalBenches} banchi)`;
  }

  async function adjustBench(benchId, delta) {
    try {
      await api(`/api/benches/${encodeURIComponent(benchId)}/adjust`, {
        method: 'POST',
        body: JSON.stringify({ delta }),
      });
    } catch (err) {
      showToast(err.message);
    }
  }

  // =========================================================
  // RENDER: VOLONTARI
  // =========================================================
  function countBookingsForVolunteer(name) {
    let count = 0;
    Object.values(state.bookings || {}).forEach((list) => {
      if (Array.isArray(list) && list.some((v) => sameName(v, name))) {
        count++;
      }
    });
    return count;
  }

  function renderVolunteers() {
    const list = state.volunteers || [];
    volunteersCountEl.textContent = String(list.length);

    volunteersListEl.innerHTML = '';
    if (!list.length) {
      volunteersListEl.innerHTML = '<li class="empty-state">Nessun volontario presente.</li>';
      return;
    }

    const frag = document.createDocumentFragment();
    list.forEach((name) => {
      const li = document.createElement('li');
      const isMe = sameName(name, currentUser);
      li.className = 'volunteer-row' + (isMe ? ' is-me' : '');

      const shifts = countBookingsForVolunteer(name);
      const info = document.createElement('div');
      info.className = 'volunteer-info';
      info.innerHTML = `
        <span class="volunteer-avatar">${name.charAt(0).toUpperCase()}</span>
        <div>
          <div class="volunteer-name">${escapeHtml(name)}${isMe ? ' (tu)' : ''}</div>
          <div class="volunteer-meta">${shifts === 1 ? '1 turno prenotato' : `${shifts} turni prenotati`}</div>
        </div>
      `;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-icon-btn';
      delBtn.title = `Rimuovi ${name}`;
      delBtn.setAttribute('aria-label', `Rimuovi ${name}`);
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
      delBtn.addEventListener('click', () => removeVolunteer(name));

      li.append(info, delBtn);
      frag.appendChild(li);
    });
    volunteersListEl.appendChild(frag);
  }

  async function removeVolunteer(name) {
    if (!confirm(`Vuoi rimuovere "${name}" dall'elenco volontari?`)) return;
    try {
      await api(`/api/volunteers/${encodeURIComponent(name)}`, { method: 'DELETE' });
      showToast(`${name} rimosso`);
    } catch (err) {
      showToast(err.message);
    }
  }

  // =========================================================
  // RENDER: MATERIALE
  // =========================================================
  function isRegisteredVolunteer(name) {
    if (!name || !name.trim()) return false;
    return (state.volunteers || []).some((v) => sameName(v, name));
  }

  function populateOwnerSelect(selectEl, selectedValue) {
    const prev = selectedValue ?? selectEl.value;
    selectEl.innerHTML = '';
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'Da portare...';
    selectEl.appendChild(emptyOpt);

    (state.volunteers || []).forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      if (sameName(v, prev)) opt.selected = true;
      selectEl.appendChild(opt);
    });
  }

  function renderMaterials() {
    populateOwnerSelect(newMaterialOwner, newMaterialOwner.value);

    const items = state.materials || [];
    materialsCountEl.textContent = String(items.length);
    materialsListEl.innerHTML = '';

    if (!items.length) {
      materialsListEl.innerHTML = '<li class="empty-state">Nessun attrezzo aggiunto ancora. Aggiungi il primo qui sopra!</li>';
      return;
    }

    const frag = document.createDocumentFragment();
    items.forEach((item) => {
      const present = isRegisteredVolunteer(item.broughtBy);
      const li = document.createElement('li');
      li.className = 'material-row' + (present ? ' is-present' : '');

      const main = document.createElement('div');
      main.className = 'material-main';
      main.innerHTML = `
        <div class="material-name">${escapeHtml(item.name)}</div>
        <div class="material-status">${present ? `Presente · porta ${escapeHtml(item.broughtBy)}` : 'Manca chi lo porta'}</div>
      `;

      const select = document.createElement('select');
      select.className = 'material-owner-select';
      select.setAttribute('aria-label', `Chi porta ${item.name}`);
      populateOwnerSelect(select, item.broughtBy);
      select.addEventListener('change', () => updateMaterialOwner(item.id, select.value));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-icon-btn';
      delBtn.title = `Elimina ${item.name}`;
      delBtn.setAttribute('aria-label', `Elimina ${item.name}`);
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
      delBtn.addEventListener('click', () => deleteMaterial(item.id, item.name));

      li.append(main, select, delBtn);
      frag.appendChild(li);
    });

    materialsListEl.appendChild(frag);
  }

  async function updateMaterialOwner(id, broughtBy) {
    try {
      await api(`/api/materials/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ broughtBy }),
      });
      showToast(broughtBy ? `Assegnato a ${broughtBy}` : 'Assegnazione rimossa');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteMaterial(id, name) {
    if (!confirm(`Eliminare "${name}" dalla lista materiale?`)) return;
    try {
      await api(`/api/materials/${encodeURIComponent(id)}`, { method: 'DELETE' });
      showToast('Materiale eliminato');
    } catch (err) {
      showToast(err.message);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderAll() {
    renderCalendar();
    renderMap();
    renderVolunteers();
    renderMaterials();
  }

  // Event listeners
  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loginAs(loginNameInput.value);
  });

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  weekPrevBtn.addEventListener('click', () => {
    weekMonday = addDays(weekMonday, -7);
    renderCalendar();
  });

  weekNextBtn.addEventListener('click', () => {
    weekMonday = addDays(weekMonday, 7);
    renderCalendar();
  });

  weekTodayBtn.addEventListener('click', () => {
    weekMonday = getMondayOfWeek(new Date());
    renderCalendar();
  });

  addVolunteerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = newVolunteerInput.value.trim();
    if (!name) return;
    try {
      const data = await api('/api/volunteers', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      newVolunteerInput.value = '';
      showToast(`${data.volunteer} aggiunto!`);
    } catch (err) {
      showToast(err.message);
    }
  });

  addMaterialForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = newMaterialName.value.trim();
    const broughtBy = newMaterialOwner.value;
    if (!name) return;
    try {
      await api('/api/materials', {
        method: 'POST',
        body: JSON.stringify({ name, broughtBy }),
      });
      newMaterialName.value = '';
      newMaterialOwner.value = '';
      showToast('Materiale aggiunto!');
    } catch (err) {
      showToast(err.message);
    }
  });

  userPillBtn.addEventListener('click', () => {
    dialogCurrentUser.textContent = currentUser;
    switchDialog.showModal();
  });

  dialogCancel.addEventListener('click', () => switchDialog.close());
  dialogLogout.addEventListener('click', () => {
    switchDialog.close();
    localStorage.removeItem(STORAGE_USER_KEY);
    currentUser = '';
    showLogin();
  });

  // Live SSE sync across all phones (pauses in background to save Render hours & bandwidth)
  let liveEventSource = null;
  let sseReconnectTimer = null;

  function disconnectLiveEvents() {
    clearTimeout(sseReconnectTimer);
    if (liveEventSource) {
      liveEventSource.close();
      liveEventSource = null;
    }
  }

  function connectLiveEvents() {
    if (document.hidden || liveEventSource) return;
    try {
      const es = new EventSource('/api/events');
      liveEventSource = es;
      es.addEventListener('state', (evt) => {
        try {
          applyState(JSON.parse(evt.data));
        } catch {}
      });
      es.onerror = () => {
        disconnectLiveEvents();
        if (!document.hidden) {
          sseReconnectTimer = setTimeout(connectLiveEvents, 5000);
        }
      };
    } catch {}
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      disconnectLiveEvents();
    } else {
      api('/api/state').then(applyState).catch(() => {});
      connectLiveEvents();
    }
  });

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }

  // Boot
  async function init() {
    try {
      const initial = await api('/api/state');
      state = initial;
    } catch {
      showToast('Connessione al server non riuscita');
    }

    if (currentUser) {
      enterApp();
    } else {
      showLogin();
    }
    connectLiveEvents();
  }

  init();
})();
