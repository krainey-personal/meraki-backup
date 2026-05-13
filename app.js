// Meraki Backup Tool — client-side logic.
//
// Security model: the API key is held only in this module's closure. It is
// sent on each request to /api/meraki/* (a pass-through proxy in the same
// project that forwards to api.meraki.com). The key is never written to
// localStorage, sessionStorage, cookies, the URL, or any persistent store.

(() => {
  const API_BASE = '/api/meraki';

  const state = {
    apiKey: null,
    orgs: [],
    selectedOrg: null,
    networks: [],
    selectedNetworkIds: new Set(),
    backup: null,
  };

  // ---------- DOM helpers ----------

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function showStep(id) {
    $$('.step').forEach((el) => el.classList.toggle('active', el.id === id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showError(containerSel, message) {
    const el = $(containerSel);
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function hideError(containerSel) {
    const el = $(containerSel);
    if (el) el.classList.add('hidden');
  }

  // ---------- Meraki API client ----------

  async function meraki(path, { method = 'GET', body, retries = 3 } = {}) {
    const url = `${API_BASE}/${path.replace(/^\//, '')}`;
    const init = {
      method,
      headers: {
        'X-Cisco-Meraki-API-Key': state.apiKey,
        'Content-Type': 'application/json',
      },
    };
    if (body !== undefined) init.body = JSON.stringify(body);

    let attempt = 0;
    while (true) {
      const res = await fetch(url, init);
      if (res.status === 429 && attempt < retries) {
        const retryAfter = parseInt(res.headers.get('Retry-After') || '2', 10);
        await sleep((retryAfter || 2) * 1000);
        attempt++;
        continue;
      }
      if (!res.ok) {
        const text = await res.text();
        const err = new Error(`Meraki API ${res.status}: ${text || res.statusText}`);
        err.status = res.status;
        throw err;
      }
      const contentType = res.headers.get('Content-Type') || '';
      return contentType.includes('application/json') ? res.json() : res.text();
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Step 1: API key & org load ----------

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    hideError('#auth-error');
    const key = $('#api-key').value.trim();
    if (!key) return;
    state.apiKey = key;

    const submitBtn = e.target.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Connecting…';

    try {
      const orgs = await meraki('organizations');
      state.orgs = orgs;
      populateOrgs(orgs);
      showStep('step-org');
    } catch (err) {
      state.apiKey = null;
      const msg = err.status === 401
        ? 'That API key was rejected by Meraki. Please double-check and try again.'
        : `Could not connect: ${err.message}`;
      showError('#auth-error', msg);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Connect';
    }
  });

  // ---------- Step 2: Org selection ----------

  function populateOrgs(orgs) {
    const select = $('#org-select');
    select.innerHTML = '';
    orgs
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((org) => {
        const opt = document.createElement('option');
        opt.value = org.id;
        opt.textContent = org.name;
        select.appendChild(opt);
      });
    $('#org-loading').classList.add('hidden');
    $('#org-form').classList.remove('hidden');
  }

  $('#org-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const orgId = $('#org-select').value;
    state.selectedOrg = state.orgs.find((o) => o.id === orgId);
    showStep('step-networks');
    await loadNetworks(orgId);
  });

  // ---------- Step 3: Network selection ----------

  async function loadNetworks(orgId) {
    $('#networks-loading').classList.remove('hidden');
    $('#networks-form').classList.add('hidden');
    $('#network-list').innerHTML = '';
    state.networks = [];
    state.selectedNetworkIds.clear();

    try {
      const nets = await meraki(`organizations/${orgId}/networks?perPage=1000`);
      state.networks = nets.slice().sort((a, b) => a.name.localeCompare(b.name));
      renderNetworks(state.networks);
      $('#networks-loading').classList.add('hidden');
      $('#networks-form').classList.remove('hidden');
    } catch (err) {
      $('#networks-loading').textContent = `Failed to load networks: ${err.message}`;
    }
  }

  function renderNetworks(networks) {
    const list = $('#network-list');
    list.innerHTML = '';
    if (networks.length === 0) {
      list.innerHTML = '<div class="loading">No networks found.</div>';
      return;
    }
    networks.forEach((net) => {
      const row = document.createElement('label');
      row.className = 'network-row';
      row.dataset.name = net.name.toLowerCase();
      const products = (net.productTypes || []).join(', ');
      row.innerHTML = `
        <input type="checkbox" value="${net.id}" />
        <span class="name"></span>
        <span class="tags"></span>
      `;
      row.querySelector('.name').textContent = net.name;
      row.querySelector('.tags').textContent = products;
      const checkbox = row.querySelector('input');
      checkbox.checked = state.selectedNetworkIds.has(net.id);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) state.selectedNetworkIds.add(net.id);
        else state.selectedNetworkIds.delete(net.id);
      });
      list.appendChild(row);
    });
  }

  $('#net-filter').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase().trim();
    $$('#network-list .network-row').forEach((row) => {
      row.style.display = !q || row.dataset.name.includes(q) ? '' : 'none';
    });
  });

  $('#select-all').addEventListener('click', () => {
    $$('#network-list .network-row').forEach((row) => {
      if (row.style.display === 'none') return;
      const cb = row.querySelector('input');
      cb.checked = true;
      state.selectedNetworkIds.add(cb.value);
    });
  });

  $('#select-none').addEventListener('click', () => {
    $$('#network-list .network-row input').forEach((cb) => {
      cb.checked = false;
      state.selectedNetworkIds.delete(cb.value);
    });
  });

  $$('button[data-back]').forEach((btn) => {
    btn.addEventListener('click', () => showStep(btn.dataset.back));
  });

  $('#networks-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.selectedNetworkIds.size === 0) {
      alert('Select at least one network.');
      return;
    }
    showStep('step-backup');
    await runBackup();
  });

  // ---------- Step 4: Backup ----------

  // Each entry: { key, label, path, productType (optional gate) }
  const BACKUP_ITEMS = [
    { key: 'mx_l7_firewall',       label: 'MX L7 firewall rules',   path: (n) => `networks/${n}/appliance/firewall/l7FirewallRules`,    product: 'appliance' },
    { key: 'mx_1_1_nat_rules',     label: 'MX 1:1 NAT rules',       path: (n) => `networks/${n}/appliance/firewall/oneToOneNatRules`,  product: 'appliance' },
    { key: 'mx_l3_firewall',       label: 'MX L3 firewall rules',   path: (n) => `networks/${n}/appliance/firewall/l3FirewallRules`,   product: 'appliance' },
    { key: 'mx_content_filtering', label: 'MX content filtering',   path: (n) => `networks/${n}/appliance/contentFiltering`,           product: 'appliance' },
    { key: 'mx_vlans',             label: 'MX VLANs',               path: (n) => `networks/${n}/appliance/vlans`,                      product: 'appliance' },
    { key: 'malware_settings',     label: 'AMP / malware settings', path: (n) => `networks/${n}/appliance/security/malware`,           product: 'appliance' },
    { key: 'wireless_settings',    label: 'Wireless settings',      path: (n) => `networks/${n}/wireless/settings`,                    product: 'wireless'  },
    { key: 'ssids',                label: 'Wireless SSIDs',         path: (n) => `networks/${n}/wireless/ssids`,                       product: 'wireless'  },
    { key: 'switch_port_schedules',label: 'Switch port schedules',  path: (n) => `networks/${n}/switch/portSchedules`,                 product: 'switch'    },
    { key: 'switch_acls',          label: 'Switch ACLs',            path: (n) => `networks/${n}/switch/accessControlLists`,            product: 'switch'    },
  ];

  async function runBackup() {
    $('#progress').innerHTML = '';
    $('#backup-done').classList.add('hidden');

    const selected = state.networks.filter((n) => state.selectedNetworkIds.has(n.id));
    const result = {
      meta: {
        exportedAt: new Date().toISOString(),
        organizationId: state.selectedOrg.id,
        organizationName: state.selectedOrg.name,
        toolVersion: '1.0.0',
      },
      networks: {},
    };

    for (const net of selected) {
      const row = addProgressRow(net.name);
      try {
        const captured = await backupNetwork(net, (label) => {
          row.querySelector('.status').textContent = label;
        });
        result.networks[net.id] = {
          name: net.name,
          productTypes: net.productTypes || [],
          tags: net.tags || [],
          timeZone: net.timeZone || null,
          ...captured,
        };
        row.classList.add('done');
        const captured_keys = Object.keys(captured).filter((k) => captured[k] && !captured[k].__skipped);
        row.querySelector('.status').textContent = `Done · ${captured_keys.length} sections`;
      } catch (err) {
        row.classList.add('error');
        row.querySelector('.status').textContent = `Failed: ${err.message}`;
      }
    }

    state.backup = result;
    renderSummary(result);
    $('#backup-done').classList.remove('hidden');
  }

  function addProgressRow(name) {
    const row = document.createElement('div');
    row.className = 'progress-row';
    row.innerHTML = '<span class="net-name"></span><span class="status">Starting…</span>';
    row.querySelector('.net-name').textContent = name;
    $('#progress').appendChild(row);
    return row;
  }

  async function backupNetwork(net, onStatus) {
    const products = new Set(net.productTypes || []);
    const captured = {};

    const applicable = BACKUP_ITEMS.filter((item) => !item.product || products.has(item.product));
    let completed = 0;

    await Promise.all(
      applicable.map(async (item) => {
        try {
          const data = await meraki(item.path(net.id));
          captured[item.key] = data;
        } catch (err) {
          // 404 is expected for endpoints that the network's hardware doesn't support
          captured[item.key] = { __skipped: true, reason: err.message };
        } finally {
          completed++;
          onStatus(`${completed}/${applicable.length} sections`);
        }
      })
    );

    return captured;
  }

  function renderSummary(result) {
    const list = $('#summary-list');
    list.innerHTML = '';
    const netCount = Object.keys(result.networks).length;
    const li1 = document.createElement('li');
    li1.textContent = `${netCount} network${netCount === 1 ? '' : 's'} from ${result.meta.organizationName}`;
    list.appendChild(li1);

    let totalSections = 0;
    Object.values(result.networks).forEach((n) => {
      Object.keys(n).forEach((k) => {
        if (k === 'name' || k === 'productTypes' || k === 'tags' || k === 'timeZone') return;
        if (n[k] && !n[k].__skipped) totalSections++;
      });
    });
    const li2 = document.createElement('li');
    li2.textContent = `${totalSections} configuration sections captured`;
    list.appendChild(li2);

    const li3 = document.createElement('li');
    li3.textContent = `Exported at ${result.meta.exportedAt}`;
    list.appendChild(li3);
  }

  // ---------- Download ----------

  $('#download-btn').addEventListener('click', () => {
    if (!state.backup) return;
    const blob = new Blob([JSON.stringify(state.backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const orgSlug = state.selectedOrg.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meraki-backup-${orgSlug}-${ts}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  $('#start-over').addEventListener('click', () => {
    state.apiKey = null;
    state.orgs = [];
    state.selectedOrg = null;
    state.networks = [];
    state.selectedNetworkIds.clear();
    state.backup = null;
    $('#api-key').value = '';
    showStep('step-auth');
  });

  // ---------- Hardening: clear key on unload ----------

  window.addEventListener('beforeunload', () => {
    state.apiKey = null;
  });
})();
