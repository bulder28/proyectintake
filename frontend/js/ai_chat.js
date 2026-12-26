// Panel conversacional del Agente IA Real (Gemini / OpenAI / Ollama local con Tool-Calling sobre el proyecto)

import { apiFetch } from './api.js';
import { escapeHtml, navigate, openGlobalCreateModal, showToast, state } from './app.js';
import { VIEW_GUIDES } from './help_guide.js';

const chatState = {
  open: false,
  loading: false,
  status: null,
  messages: [], // { role: 'user'|'assistant', content: string, tools_used?: string[], suggested_actions?: [] }
};

function formatSimpleMarkdown(text) {
  let safe = escapeHtml(text || '');
  safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  safe = safe.replace(/`([^`]+)`/g, '<code>$1</code>');
  safe = safe.replace(/\n/g, '<br/>');
  return safe;
}

async function refreshAiStatus() {
  try {
    chatState.status = await apiFetch('/api/ai/status');
  } catch {
    chatState.status = { configured: false, local_only: true, provider: 'ollama', model: 'qwen2.5:7b' };
  }
  const pill = document.getElementById('ai-status-pill');
  if (pill && chatState.status) {
    if (chatState.status.configured) {
      pill.className = 'badge badge-green';
      pill.textContent = `🔒 LOCAL · ${chatState.status.provider.toUpperCase()} (${chatState.status.model})`;
    } else {
      pill.className = 'badge badge-amber';
      pill.textContent = '🔒 Solo IA Local (Sin activar)';
    }
  }
}

function getContextualPrompts() {
  const guide = VIEW_GUIDES[state.activeView];
  const base = [
    guide?.aiPrompt || 'Explícame de forma sencilla qué puedo hacer en esta pantalla.',
    '¿Qué bloqueos tiene el proyecto activo para pasar de fase?',
    '¿Cómo está la carga semanal del desarrollador?',
  ];
  if (state.activeView === 'intake' || state.currentUser?.role === 'DEPARTMENT_REQUESTER') {
    base[2] = 'Ayúdame a redactar una solicitud de nueva app para automatizar reportes semanales.';
  }
  return base;
}

function renderMessages() {
  const box = document.getElementById('ai-chat-messages');
  const chipsBox = document.getElementById('ai-quick-prompts');
  if (!box) return;

  if (chipsBox) {
    const prompts = getContextualPrompts();
    chipsBox.innerHTML = prompts
      .map((p) => `<button type="button" class="ai-chip-btn" data-prompt="${escapeHtml(p)}">${escapeHtml(p)}</button>`)
      .join('');
    chipsBox.querySelectorAll('.ai-chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => sendAiMessage(btn.dataset.prompt));
    });
  }

  if (chatState.status && !chatState.status.configured) {
    box.innerHTML = `
      <div class="ai-setup-card">
        <h4 style="margin:0 0 6px 0;color:var(--blue-text);">🔒 IA 100% Local y Privada (Cero Nube)</h4>
        <p style="margin:0 0 8px 0;font-size:12.5px;line-height:1.5;">
          Por seguridad y confidencialidad de <strong>STULZ</strong>, ProyectIntake <strong>bloquea cualquier envío a APIs externas en la nube</strong>. El Agente IA solo se conecta a un modelo ejecutándose en tu propio PC o servidor interno LAN:
        </p>
        <div style="font-size:12px;color:var(--text-secondary);margin-bottom:10px;">
          <ol style="margin:6px 0 0 18px;padding:0;line-height:1.6;">
            <li>Instala <strong>Ollama</strong> (<code>ollama.com</code>) o <strong>LM Studio</strong> en tu equipo o VM interna.</li>
            <li>Descarga un modelo local rápido: <code>ollama pull qwen2.5:7b</code> (o <code>llama3.1:8b</code>).</li>
            <li>Actívalo en <strong>⚙️ Configuración → Agente IA 100% Local</strong> y pulsa <em>Detectar modelos locales</em>.</li>
          </ol>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-ai-goto-settings">⚙️ Configurar IA Local (Ollama / LM Studio) →</button>
      </div>
    `;
    box.querySelector('#btn-ai-goto-settings')?.addEventListener('click', () => {
      closeAiPanel();
      navigate('settings');
    });
    return;
  }

  if (!chatState.messages.length) {
    box.innerHTML = `
      <div class="ai-welcome-msg">
        <strong>Hola, ${escapeHtml((state.currentUser?.full_name || '').split(' ')[0] || 'equipo')} 👋</strong>
        <p style="margin:4px 0 0 0;font-size:12.5px;color:var(--text-secondary);">
          Soy tu Copiloto IA conectado en vivo al proyecto. Pregúntame en lenguaje natural qué hacer en esta pantalla, pídemelo sin tecnicismos o dime qué idea quieres convertir en solicitud.
        </p>
      </div>
    `;
    return;
  }

  box.innerHTML = chatState.messages
    .map((m, idx) => {
      const isUser = m.role === 'user';
      const toolsBadge =
        !isUser && m.tools_used?.length
          ? `<div class="ai-tools-trace">🔍 Consultado en vivo: ${escapeHtml([...new Set(m.tools_used)].join(', '))}</div>`
          : '';
      const actionsHtml =
        !isUser && m.suggested_actions?.length
          ? `<div class="ai-actions-row">${m.suggested_actions
              .map(
                (a, aIdx) =>
                  `<button type="button" class="btn btn-outline btn-sm ai-action-exec" data-msg="${idx}" data-act="${aIdx}">${escapeHtml(a.label || 'Ejecutar')}</button>`
              )
              .join('')}</div>`
          : '';
      return `
        <div class="ai-msg ${isUser ? 'ai-msg-user' : 'ai-msg-assistant'}">
          ${toolsBadge}
          <div class="ai-msg-body">${formatSimpleMarkdown(m.content)}</div>
          ${actionsHtml}
        </div>
      `;
    })
    .join('');

  if (chatState.loading) {
    box.innerHTML += `<div class="ai-msg ai-msg-assistant"><div class="ai-msg-body muted">⏳ Consultando datos reales del proyecto y pensando...</div></div>`;
  }

  box.querySelectorAll('.ai-action-exec').forEach((btn) => {
    btn.addEventListener('click', () => {
      const msg = chatState.messages[Number(btn.dataset.msg)];
      const act = msg?.suggested_actions?.[Number(btn.dataset.act)];
      if (!act) return;
      if (act.type === 'navigate') {
        closeAiPanel();
        navigate(act.view, act.project_id ? { projectId: act.project_id } : {});
      } else if (act.type === 'prefill_intake') {
        closeAiPanel();
        openGlobalCreateModal('intake', act.draft);
      }
    });
  });

  box.scrollTop = box.scrollHeight;
}

export async function sendAiMessage(text) {
  const clean = String(text || '').trim();
  if (!clean || chatState.loading) return;

  if (!chatState.status) await refreshAiStatus();
  if (!chatState.status?.configured) {
    renderMessages();
    showToast('Conecta primero un proveedor IA real en ⚙️ Configuración → Agente IA', 'info');
    return;
  }

  const historySnapshot = chatState.messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
  chatState.messages.push({ role: 'user', content: clean });
  chatState.loading = true;
  renderMessages();

  try {
    const res = await apiFetch('/api/ai/chat', {
      method: 'POST',
      body: {
        message: clean,
        history: historySnapshot,
        active_view: state.activeView,
        active_project_id: state.activeProjectId,
      },
    });
    chatState.messages.push({
      role: 'assistant',
      content: res.reply,
      tools_used: res.tools_used || [],
      suggested_actions: res.suggested_actions || [],
    });
  } catch (err) {
    chatState.messages.push({
      role: 'assistant',
      content: `⚠️ No pude completar la consulta con el proveedor IA: ${err.message}`,
    });
  } finally {
    chatState.loading = false;
    renderMessages();
  }
}

export async function openAiPanel(prefillPrompt = '') {
  chatState.open = true;
  document.getElementById('ai-panel')?.classList.remove('hidden');
  await refreshAiStatus();
  renderMessages();
  const input = document.getElementById('ai-chat-input');
  if (input) {
    if (prefillPrompt) {
      input.value = prefillPrompt;
      if (chatState.status?.configured) {
        input.value = '';
        sendAiMessage(prefillPrompt);
        return;
      }
    }
    input.focus();
  }
}

export function closeAiPanel() {
  chatState.open = false;
  document.getElementById('ai-panel')?.classList.add('hidden');
}

export function setupAiPanel() {
  const openBtn = document.getElementById('btn-open-ai');
  const closeBtn = document.getElementById('ai-panel-close');
  const clearBtn = document.getElementById('ai-panel-clear');
  const form = document.getElementById('ai-chat-form');
  const input = document.getElementById('ai-chat-input');

  openBtn?.addEventListener('click', () => {
    if (chatState.open) closeAiPanel();
    else openAiPanel();
  });
  closeBtn?.addEventListener('click', closeAiPanel);
  clearBtn?.addEventListener('click', () => {
    chatState.messages = [];
    renderMessages();
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = input.value;
    input.value = '';
    sendAiMessage(val);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && chatState.open) closeAiPanel();
  });
}
