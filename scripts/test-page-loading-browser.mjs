// Builds two real PWA versions, changes the server while a tab stays open,
// and checks routing, delayed counts, scroll and multilingual admin search.
// Every API/model request is mocked; no production data or paid model is used.
import { createServer as httpServer } from 'node:http';
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { build } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
const base = await mkdtemp(join(tmpdir(), 'inuchat-loading-'));
const baseline = process.argv.includes('--baseline');
const sceneLoopOnly = process.argv.includes('--scene-loop-only');
const gradientOnly = process.argv.includes('--gradient-only');
const composerOnly = process.argv.includes('--composer-only');
const cinemaOnly = process.argv.includes('--cinema-only');
const headerOnly = process.argv.includes('--header-only');
const label = baseline ? 'before' : 'after';
process.env.VITE_SUPABASE_URL = 'https://loading-check.test';
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key';
process.env.VITE_ADMIN_EMAIL = 'admin@example.test';
for (const version of sceneLoopOnly || composerOnly || gradientOnly || headerOnly || cinemaOnly ? ['v1'] : ['v1', 'v2']) {
    await build({ root, configFile: root + '/vite.config.ts', logLevel: 'error', build: { outDir: base + '/' + label + '/' + version, emptyOutDir: true }, plugins: [{ name: 'deployment-fixture', transform(code, id) {
        if (id.endsWith('/pages/ChatPage.tsx')) {
            // Use equivalent, freshly allocated palette snapshots during the
            // preparing render. Only the browser test build injects this fixture.
            code = code.replace('const sceneEdges = useSceneEdges(scrollRef, sceneHistory);', `
                const sceneEdges = useSceneEdges(scrollRef, sending && location.search === '?scene-layout-loop-fixture'
                    ? new Map([...sceneHistory].map(([id, palette]) => [id, { ...palette }])) : sceneHistory);`);
        }
        if (id.endsWith('/pages/ChatPage.tsx') || id.endsWith('/pages/SessionsPage.tsx')) return code + `\nconsole.info('deployment fixture ${version}');`;
    } }] });
}
let version = 'v1';
let appEntryUnavailable = false;
const failedAssets = [];
const server = httpServer(async (req, res) => {
    try {
        let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        if (appEntryUnavailable && path === '/') {
            res.writeHead(503).end();
            return;
        }
        if (path === '/')
            path = '/index.html';
        let file = base + '/' + label + '/' + version + path;
        try {
            if (!(await stat(file)).isFile())
                throw Error();
        }
        catch {
            if (path.startsWith('/assets/')) {
                failedAssets.push(path);
                res.writeHead(404);
                res.end('missing old asset');
                return;
            }
            file = base + '/' + label + '/' + version + '/index.html';
        }
        const body = await readFile(file);
        res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(body);
    }
    catch {
        res.writeHead(500);
        res.end();
    }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const launchOptions = { headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH };
const browser = sceneLoopOnly && process.argv.includes('--webkit') ? await webkit.launch(launchOptions)
    : await chromium.launch({ ...launchOptions, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', '--disable-software-rasterizer'] });
const userId = '10000000-0000-0000-0000-000000000001', workId = '20000000-0000-0000-0000-000000000001', sessionId = '30000000-0000-0000-0000-000000000001';
const work = { id: workId, creator_id: userId, title: 'Test work', description: 'Description', visibility: 'public', thumbnail_url: null, main_prompt: 'story', default_theme_id: null, default_theme_variant: null };
const session = { id: sessionId, user_id: userId, work_id: workId, title: 'Test room', total_cost: 0, persona_id: null, start_config_id: null, summary: '', summary_last_turn: 0, active_plugins: [], combined_work_ids: [], work_combination_enabled: true, theme_override: 'builtin', theme_id: null, model_override: 'test/model', user_note: '', theme_variant: 'light', is_archived: false };
const profile = { id: userId, display_name: 'Tester', preferred_theme_mode: 'light', preferred_theme_variant: 'light', prefer_work_theme: false, preferred_theme_id: null, default_model: 'test/model', default_provider: 'openrouter', default_reasoning_enabled: false, default_output_tokens: 1024, default_temperature: 1 };
let messages = Array.from({ length: 16 }, (_, i) => ({ id: 'message-' + i, session_id: sessionId, role: i % 2 ? 'assistant' : 'user', content: ('Message ' + i + ' story line.\n\n').repeat(12), turn_index: 1 + Math.floor(i / 2), created_at: new Date(1700000000000 + i * 1000).toISOString(), is_hidden: false, is_active_variant: true, generation_status: 'complete', command_name: null, command_id: null, cost: 0, output_tokens: 0, input_tokens: 0, reroll_index: 1 }));
const requests = [];
let delayCounts = 0;
let delayCreators = 0, holdGenerationContext = false, releaseGenerationContext;
let failContextRequests = 0, failMessagePageRequests = 0;
let modelRequests = 0;
let editConnectionFailure = '';
let contextDelay = 0, contextFailure = false;
let createCalls = 0;
let startDelay = 0, startFailure = false;
let modelDelay = 0, nextPageSnapshotDelay = 0;
let themeDelay = 0, themeRows = [], generationSummaryTurn = 0;
let failRerollSummary = false, failRerollCommand = false;
let failFinalCommits = 0, loseBeginReply = false;
const modelPayloads = [];
let branchCalls = 0, failBranchReply = false, branchResult = null, branchDelay = 0;
const timelineBranch = '30000000-0000-0000-0000-000000000002';
const timelineLeftBranch = '30000000-0000-0000-0000-000000000004';
const timelineNotes = [{ session_id: timelineBranch, turn_index: 67, content: 'Branch note to delete' }];
let timelineHasBranch = true;
let timelineBranchTurn = 70;
let timelineMainId = sessionId;
const timelineEndColors = new Map();
const timelineEndNotes = new Map();
const timelineLineColors = new Map();
const timelinePresets = [
    { id: 'magenta', label: '마젠타', hex: '#d640a8', position: 1, enabled: true },
    { id: 'cyan', label: '시안', hex: '#008da8', position: 2, enabled: true },
    { id: 'yellow', label: '옐로', hex: '#b58200', position: 3, enabled: true },
];
messages = messages.map(message => ({ ...message, content_version: 0 }));
const errors = [];
async function setup(context) {
    await context.addInitScript(({ userId }) => { localStorage.setItem('inuchat.interface-design.v2-migrated.v1', 'true'); localStorage.setItem('chatforme.apiKeys', JSON.stringify({ openrouter: 'mock-only-key' })); localStorage.setItem('sb-loading-check-auth-token', JSON.stringify({ access_token: 'test-access-token', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: userId, email: 'admin@example.test', aud: 'authenticated', role: 'authenticated' } })); }, { userId });
    await context.route('https://loading-check.test/**', async (route) => {
        const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/rest/v1/', '');
        requests.push({ path, search: url.search, method: request.method(), at: Date.now() });
        if (path === 'rpc/session_generation_context' && failContextRequests-- > 0) return route.abort('failed');
        if (path === 'rpc/session_message_page' && failMessagePageRequests-- > 0) return route.abort('failed');
        const single = request.headers().accept?.includes('vnd.pgrst.object');
        let data = [];
        if (path === 'works')
            data = url.searchParams.has('title') ? [{ id: '20000000-0000-0000-0000-000000000002', title: '明治ロマン', description: 'Japanese unlisted work' }] : single ? work : [work];
        else if (path === 'sessions')
            data = branchResult && url.searchParams.get('id') === 'eq.'+branchResult.id ? branchResult : single || url.searchParams.has('id') ? session : [{ ...session, works: { title: work.title, thumbnail_url: null } }];
        else if (path === 'profiles')
            data = single ? profile : [profile];
        else if (path === 'public_profiles') {
            await new Promise(resolve => setTimeout(resolve, delayCreators));
            data = [{ id: userId, display_name: 'Tester' }];
        }
        else if (path === 'themes') {
            const snapshot = structuredClone(themeRows);
            await new Promise(resolve => setTimeout(resolve, themeDelay));
            data = snapshot;
        }
        else if (path === 'summary_versions' && failRerollSummary)
            return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({message:'summary context unavailable'})});
        else if (path === 'commands' && failRerollCommand)
            return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({message:'command context unavailable'})});
        else if (path === 'start_configs') {
            await new Promise(resolve => setTimeout(resolve, startDelay));
            if (startFailure) return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({message:'start settings unavailable'})});
            data = [{id:'opening-config',work_id:workId,name:'Opening',is_default:true,initial_message:'Opening story',initial_context:'Opening context',keep_turns:5}];
        }
        else if (path === 'platform_config') {
            await new Promise(resolve => setTimeout(resolve, contextDelay));
            if (contextFailure) return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'42501',message:'context unavailable'})});
            data = { system_prompt: '', theme_prompt: '' };
        }
        else if (path === 'rpc/session_message_page') {
            const snapshot = structuredClone(messages), delay = nextPageSnapshotDelay;
            if (branchResult && url.searchParams.get('target_session') === branchResult.id) {
                for (const message of snapshot) message.session_id = branchResult.id;
            }
            nextPageSnapshotDelay = 0;
            if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
            data = { messages:snapshot, hasOlder: false, oldestTurn: 1, totalUserTurns: snapshot.filter(m=>m.role==='user'&&!m.is_hidden&&m.is_active_variant).length };
        }
        else if (path === 'rpc/get_session_timeline') data = {
            group_id: timelineHasBranch ? '30000000-0000-0000-0000-000000000003' : null, main_id: timelineHasBranch ? timelineMainId : sessionId,
            rooms: [
                { id: sessionId, title: session.title, parent_session_id: null, fork_turn: null, last_turn: timelineHasBranch ? 70 : 54 },
                ...(timelineHasBranch ? [
                    { id: timelineBranch, title: 'Timeline branch', parent_session_id: sessionId, fork_turn: 65, last_turn: timelineBranchTurn,
                        end_color: timelineEndColors.get(timelineBranch) ?? null, end_note: timelineEndNotes.get(timelineBranch) ?? null,
                        line_color: timelineLineColors.get(timelineBranch) ?? null },
                    { id: timelineLeftBranch, title: 'Timeline left branch', parent_session_id: sessionId, fork_turn: 68, last_turn: 68 },
                ] : []),
            ],
            notes: timelineHasBranch ? [
                { session_id: timelineBranch, turn_index: 65, content: 'Right fork memo' },
                { session_id: sessionId, turn_index: 69, content: 'Shared main turn memo' },
                { session_id: timelineBranch, turn_index: 69, content: 'Shared branch memo' },
                { session_id: timelineLeftBranch, turn_index: 68, content: 'Left fork memo' },
                ...timelineNotes,
            ] : [],
        };
        else if (path === 'timeline_color_presets') {
            if (request.method() === 'POST') {
                for (const preset of request.postDataJSON()) {
                    const index = timelinePresets.findIndex(item => item.id === preset.id);
                    if (index >= 0) timelinePresets[index] = preset;
                    else timelinePresets.push(preset);
                }
            }
            data = timelinePresets;
        }
        else if (path === 'rpc/save_session_timeline_end_color') {
            const input = request.postDataJSON();
            timelineEndColors.set(input.target_session, input.note_color);
            data = null;
        }
        else if (path === 'rpc/save_session_timeline_end_note') {
            const input = request.postDataJSON();
            timelineEndNotes.set(input.target_session, input.note_text.trim() || null);
            data = null;
        }
        else if (path === 'rpc/save_session_timeline_line_color') {
            const input = request.postDataJSON();
            timelineLineColors.set(input.target_session, input.note_color);
            data = null;
        }
        else if (path === 'rpc/save_session_timeline_note') {
            const input = request.postDataJSON();
            timelineNotes.push({
                session_id: input.target_session, turn_index: input.target_turn, content: input.note_text,
                point_color: input.note_color, color_next_segment: input.color_next,
            });
            data = null;
        }
        else if (path === 'rpc/delete_session_timeline_note') {
            const input = request.postDataJSON();
            const index = timelineNotes.findIndex(note => note.session_id === input.target_session
                && note.turn_index === input.target_turn && note.content === input.expected_note_text);
            data = index >= 0;
            if (data) timelineNotes.splice(index, 1);
        }
        else if (path === 'rpc/semi_session_context') data = null;
        else if (path === 'rpc/get_scene_share_theme') data = { id: null, variant: 'dark' };
        else if (path === 'rpc/session_generation_context') {
            if (holdGenerationContext) await new Promise(resolve => releaseGenerationContext = resolve);
            data = { messages, summary: '', summaryLastTurn: generationSummaryTurn };
        }
        else if (path === 'rpc/select_session_variant') {
            const input = request.postDataJSON();
            const inGroup = m => m.role==='assistant'&&(m.reroll_group_id??m.id)===input.target_group;
            const active = messages.find(m=>inGroup(m)&&m.is_active_variant);
            if (active?.id!==input.target_message && input.expected_active && active?.id!==input.expected_active)
                return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({code:'40001',message:'Response selection changed'})});
            messages=messages.map(m=>inGroup(m)?{...m,reroll_group_id:input.target_group,is_active_variant:m.id===input.target_message,
                content_version:m.content_version+(m.is_active_variant!==(m.id===input.target_message)?1:0)}:m);
            data=null;
        }
        else if (path === 'rpc/mutate_session_message') {
            const input = request.postDataJSON();
            let current = messages.find(message => message.id === input.target_message);
            const edit = input.operation === 'edit';
            if (editConnectionFailure === 'before') { editConnectionFailure = ''; return route.abort('failed'); }
            if (current && !(edit && current.content === input.message_text && current.command_name === input.command_label && current.command_id === input.command_uuid)) {
                if (current.content_version !== input.expected_version || current.command_name !== input.expected_command_name || current.command_id !== input.expected_command_id) {
                    return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({code:'40001',message:'changed'}) });
                }
                if (edit) {
                    current = { ...current, content: input.message_text, command_id: input.command_uuid, command_name: input.command_label, content_version: current.content_version + 1 };
                    messages = messages.map(message => message.id === current.id ? current : message);
                } else messages = messages.filter(message => message.id !== current.id);
            }
            data = { message: edit ? current : null, replacement: null, session, deleted: !edit };
            if (editConnectionFailure === 'after') { editConnectionFailure = ''; return route.abort('failed'); }
        }
        else if (path === 'rpc/create_session_with_start') { createCalls++; assert.equal(request.postDataJSON().target_config,'opening-config'); data = sessionId; }
        else if (path === 'rpc/branch_session_at_message') {
            branchCalls++;
            const branch = request.postDataJSON();
            const source = branch.target_session === branchResult?.id ? branchResult : session;
            branchResult = {...session,id:branch.branch_id,title:branch.branch_title ?? source.title + ' (분기)'};
            data = branchResult.id;
            if (branchDelay) await new Promise(resolve=>setTimeout(resolve,branchDelay));
            if (failBranchReply) { failBranchReply=false; return route.abort('failed'); }
        }
        else if (path === 'rpc/recover_expired_session_responses') data = 0;
        else if (path === 'rpc/begin_session_response') {
            const input = request.postDataJSON();
            let draft = messages.find(message => message.id === input.response_id);
            let userMessage = messages.find(message => message.id === input.user_message_id) ?? null;
            const replayed = !!draft;
            if (!draft) {
                if (input.user_message_id) {
                    userMessage = { ...messages[0], id:input.user_message_id, session_id:sessionId, role:'user', content:input.user_text, turn_index:input.requested_turn,
                        command_id:input.user_command_id, command_name:input.user_command_name, command_prompt:input.user_command_prompt,
                        content_version:0, is_active_variant:true, is_hidden:false, generation_status:'complete', created_at:new Date().toISOString() };
                    messages.push(userMessage);
                }
                draft = { ...messages[0], id:input.response_id, session_id:sessionId, role:'assistant', content:'', turn_index:input.requested_turn,
                    reroll_group_id:input.reroll_message, reroll_index:input.requested_variant, is_active_variant:!input.reroll_message,
                    content_version:0, is_hidden:false, generation_status:'streaming', created_at:new Date().toISOString() };
                messages.push(draft);
            }
            data = { draft, userMessage, replayed };
            if (loseBeginReply) { loseBeginReply=false; return route.abort('failed'); }
        }
        else if (path === 'rpc/interrupt_session_response') {
            const input = request.postDataJSON();
            const ai = {...messages.find(message=>message.id===input.target_message),content:input.response_text,generation_status:'interrupted'};
            messages = messages.map(message=>message.id===ai.id?ai:message);
            data = {message:ai,session};
        }
        else if (path === 'rpc/finish_session_response') {
            if (failFinalCommits-- > 0) return route.abort('failed');
            const input = request.postDataJSON();
            const ai = { ...messages.find(m => m.id === input.target_message), content: input.response_text, generation_status: 'complete', usage_accounted: true };
            messages = messages.map(m => m.id === ai.id ? ai : m);
            data = { message: ai, session };
        }
        else if (path === 'rpc/session_conversation_counts') {
            await new Promise(resolve => setTimeout(resolve, delayCounts));
            data = [{ session_id: sessionId, conversation_count: messages.filter(m=>m.role==='user'&&!m.is_hidden&&m.is_active_variant).length }];
        }
        else if (path === 'messages') {
            if (request.method() === 'POST') {
                const input = request.postDataJSON();
                const item = { ...messages.at(-1), ...input, id: 'message-' + messages.length, created_at: new Date().toISOString() };
                messages.push(item);
                data = item;
            }
            else if (request.method() === 'PATCH') {
                const patch = request.postDataJSON();
                const id = (url.searchParams.get('id') || '').replace('eq.', '');
                const editing = 'command_name' in patch;
                if (editing && editConnectionFailure === 'before') { editConnectionFailure = ''; return route.abort('failed'); }
                const match = m => m.id === id && (!url.searchParams.has('content_version') || url.searchParams.get('content_version') === 'eq.' + m.content_version);
                const changed = messages.filter(match);
                messages = messages.map(m => match(m) ? { ...m, ...patch, content_version: m.content_version + (patch.content != null && patch.content !== m.content ? 1 : 0) } : m);
                if (editing && editConnectionFailure === 'after') { editConnectionFailure = ''; return route.abort('failed'); }
                data = single ? messages.find(m => m.id === id) : messages.filter(m => changed.some(c => c.id === m.id));
            }
            else {
                data = url.searchParams.has('id') ? messages.filter(m => 'eq.' + m.id === url.searchParams.get('id')) : messages;
                if (url.searchParams.get('role')==='eq.assistant') data=data.filter(m=>m.role==='assistant');
                const group=/reroll_group_id\.eq\.([^,]+)/.exec(url.searchParams.get('or')??'')?.[1];
                if (group) data=data.filter(m=>(m.reroll_group_id??m.id)===group);
            }
        }
        else if (path.startsWith('rpc/'))
            data = [];
        await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': '0-0/0' }, body: request.method() === 'HEAD' ? '' : JSON.stringify(data) });
    });
    await context.route('https://**/*', async (route) => { const url = new URL(route.request().url()); if (url.hostname === 'loading-check.test')
        return route.fallback(); if (url.pathname.endsWith('/chat/completions')) {
        modelRequests++;
        const payload = route.request().postDataJSON();
        modelPayloads.push(payload);
        if (modelDelay) await new Promise(resolve=>setTimeout(resolve,modelDelay));
        const formattingFixture = JSON.stringify(payload).includes('Generate a test response');
        const text = ('Generated AI story paragraph.\n\n').repeat(40)
            + (formattingFixture ? '~~||streamed nested spoiler~~' : '');
        return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ id: 'mock-generation', choices: [{ delta: { content: text } }], usage: { prompt_tokens: 20, completion_tokens: 40, cost: 0 } }) + '\n\ndata: [DONE]\n\n' });
    } await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
}
async function verifyLegacyBrowserTurns() {
    const previous = {
        messages, themes: themeRows,
        settings: {
            theme_override: session.theme_override,
            prompt_cache_enabled: session.prompt_cache_enabled,
            prompt_cache_auto_latest: session.prompt_cache_auto_latest,
        },
    };
    const context = await browser.newContext({ viewport: { width: 412, height: 820 }, hasTouch: true, serviceWorkers: 'block' });
    try {
        await setup(context);
        await context.addInitScript(() => {
            delete Array.prototype.at;
            delete window.ResizeObserver;
        });
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        page.on('console', message => {
            if (message.text().includes('[Inuchat] Page rendering failed')) pageErrors.push(message.text());
        });
        const palette = main => ({ main, mainText: '#ffffff', accent: '#baaacc', accentText: '#221122' });
        themeRows = ['#314256', '#453854'].map((main, index) => ({
            id: 'legacy-scene-' + index, name: 'Legacy scene ' + index, work_id: workId,
            work_shared: true, dark_colors: palette(main), light_colors: palette(main),
        }));
        for (const mode of ['builtin', null]) {
            Object.assign(session, { theme_override: mode, prompt_cache_enabled: true, prompt_cache_auto_latest: true });
            messages = previous.messages.slice(0, 4).map((message, index) => ({
                ...message, is_active_variant: true, is_hidden: false, generation_status: 'complete', reroll_group_id: null,
                role: index % 2 ? 'assistant' : 'user', turn_index: Math.floor(index / 2) + 1,
                content: 'A legacy browser turn fixture.\n\n'.repeat(5) + (index === 1 ? '{{theme::Legacy scene 0}}' : ''),
            }));
            await page.goto(origin + '/chat/' + sessionId);
            try {
                const composer = page.getByRole('textbox', { name: '메시지 입력', exact: true });
                await composer.waitFor({ timeout: 8000 });
                assert.equal(await page.evaluate(() => typeof Array.prototype.at), 'undefined');
                assert.equal(await page.evaluate(() => typeof ResizeObserver), 'undefined');
                if (mode === null) {
                    await page.waitForFunction(() => document.querySelector('.chat-composer')?.style.getPropertyValue('--page-bg') === '#314256');
                }
                const initialCount = modelRequests;
                await composer.fill('Send a turn from the legacy browser');
                await page.getByRole('button', { name: '메시지 전송', exact: true }).click();
                await page.locator('.chat-message').last().getByText(/Generated AI story paragraph/).first().waitFor({ timeout: 9000 });
                await page.getByRole('button', { name: '계속', exact: true }).click();
                await page.waitForFunction(() => [...document.querySelectorAll('.chat-message-body')].filter(body =>
                    body.textContent?.includes('Generated AI story paragraph')).length === 2 && !document.querySelector('.chat-stream'));
                assert.equal(modelRequests - initialCount, 2, 'both turns call the model once');
                assert.equal(messages.filter(message => message.content?.startsWith('Generated AI story paragraph')
                    && message.generation_status === 'complete').length, 2, 'both responses become completed turns');
                await page.getByRole('button', { name: '세션 메뉴 열기', exact: true }).click();
                await page.getByRole('dialog', { name: '세션 메뉴', exact: true }).waitFor();
                assert.deepEqual(pageErrors, []);
            } catch (error) {
                throw new Error(`Legacy browser failure (${mode ?? 'fluid'}): ${pageErrors.join(' | ')}`, { cause: error });
            }
        }
        console.log(JSON.stringify({ legacyBrowserSend: true, legacyBrowserContinue: true, missingResizeObserver: true }));
    } finally {
        Object.assign(session, previous.settings);
        messages = previous.messages;
        themeRows = previous.themes;
        await context.close();
    }
}

async function verifyFluidSceneReading() {
    const context = await browser.newContext({ viewport: { width: 420, height: 620 }, serviceWorkers: 'block' });
    const previous = { theme: session.theme_override, themes: themeRows, messages };
    try {
        await setup(context);
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        const palette = main => ({ main, mainText: '#ffffff', accent: '#baaacc', accentText: '#221122' });
        const earlier = palette('#314256'), later = palette('#453854');
        const descriptions = ['Earlier', 'Later'];
        const paletteColor = (selector, color) => page.waitForFunction(([target, expected]) =>
            document.querySelector(target)?.style.getPropertyValue('--page-bg') === expected, [selector, color]);
        session.theme_override = null;
        themeRows = [earlier, later].map((colors, index) => ({
            id: 'scene-' + index, name: descriptions[index], work_id: workId,
            work_shared: true, dark_colors: colors, light_colors: colors,
        }));
        messages = previous.messages.slice(0, 12).map((message, index) => ({
            ...message, is_active_variant: true, is_hidden: false, generation_status: 'complete',
            role: index % 2 ? 'assistant' : 'user', turn_index: Math.floor(index / 2) + 1,
            content: 'A paragraph in the fixture.\n\n'.repeat(5) +
                (index === 1 ? '{{theme::Earlier}}' : index === 9 ? '{{theme::Later}}' : ''),
        }));
        await page.goto(origin + '/chat/' + sessionId);
        await paletteColor('.chat-composer', later.main);
        const scroll = page.locator('.chat-scroll');
        const atBottom = () => page.waitForFunction(() => {
            const viewport = document.querySelector('.chat-scroll');
            return viewport && Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop) < 2;
        });
        await atBottom();
        await scroll.evaluate(viewport => {
            const placeholder = document.createElement('div');
            placeholder.id = 'late-entry-image-size';
            placeholder.style.height = '560px';
            [...viewport.querySelectorAll('[data-scroll-anchor]')].at(-1).appendChild(placeholder);
        });
        await atBottom();
        await page.locator('#late-entry-image-size').evaluate(placeholder => placeholder.remove());
        await atBottom();
        const boundary = page.locator('[data-scene-row="' + messages[9].id + '"]');
        await boundary.evaluate(row => {
            const viewport = row.closest('.chat-scroll');
            viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientHeight / 2;
        });
        await paletteColor('.chat-header', earlier.main);
        await paletteColor('.chat-composer', later.main);
        assert((await boundary.evaluate(row => getComputedStyle(row, '::before').backgroundImage)).includes('49, 66, 86'));
        const beforeResize = await scroll.evaluate(viewport => {
            const placeholder = document.createElement('div');
            placeholder.id = 'async-image-size';
            placeholder.style.height = '140px';
            viewport.querySelector('.chat-message-body').appendChild(placeholder);
            return viewport.scrollTop;
        });
        await page.waitForFunction(expected => Math.abs(document.querySelector('.chat-scroll').scrollTop - expected) < 2, beforeResize + 140);
        await page.locator('#async-image-size').evaluate(placeholder => placeholder.remove());
        await page.waitForFunction(expected => Math.abs(document.querySelector('.chat-scroll').scrollTop - expected) < 2, beforeResize);
        await scroll.evaluate(viewport => { viewport.scrollTop = 0; });
        await paletteColor('.chat-composer', earlier.main);
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
        for (const mode of ['custom', 'builtin']) {
            session.theme_override = mode;
            await page.reload();
            await page.locator('.chat-message').first().waitFor();
            assert.equal(await page.locator('[data-scene-surface]').count(), 0, mode + ' shows one theme');
        }

        const shared = { title: 'Shared scene regression', start: 1, end: 6, hideUser: true, messages: messages.map((message, index) => ({
            role: message.role, turn: message.turn_index, text: message.role === 'user' ? null : 'A shared paragraph.\n\n'.repeat(12),
            palette: index < 9 ? earlier : later,
        })) };
        await page.route('**/s/aaaa', async route => {
            const response = await route.fetch();
            const html = (await response.text()).replace('<div id="root">', '<script type="application/json" id="shared-scene-data">' +
                JSON.stringify(shared) + '</script><div id="root">');
            await route.fulfill({ response, body: html });
        });
        await page.evaluate(() => localStorage.setItem('inuchat.theme', 'light'));
        await page.goto(origin + '/s/aaaa');
        await paletteColor('.chat-header', earlier.main);
        await scroll.evaluate(viewport => { viewport.scrollTop = viewport.scrollHeight; });
        await paletteColor('.chat-header', later.main);
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
        assert.equal(await page.evaluate(() => localStorage.getItem('inuchat.theme')), 'light');
        assert.equal(await page.getByRole('img', { name: '가려진 유저 대사' }).count(), 6);
        console.log(JSON.stringify({ independentSceneEdges: true, fixedRoomThemes: true, sharedDarkReader: true, localThemePreserved: true, asyncMessageResizePreserved: true }));
    } finally {
        session.theme_override = previous.theme;
        themeRows = previous.themes;
        messages = previous.messages;
        await context.close();
    }
}

async function verifyCodeNoiseRendering() {
    const context = await browser.newContext({ viewport: { width: 420, height: 720 }, serviceWorkers: 'block' });
    const previous = messages;
    try {
        await setup(context);
        await context.route('https://loading-check.test/rest/v1/noise_text_settings*', route => route.fulfill({json:{frames_per_second:18,max_length:5}}));
        messages = previous.slice(0,2).map((message,index) => ({ ...message, content: index ? '```INFO\n  앞 {noise=5}\n**{noise=2}** *{noise=3}*\n{{noise=5}} {noise=6}\n```\n\n인라인 `{noise=4}`' : 'Test' }));
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/chat/' + sessionId);
        const block = page.locator('.chat-message-content pre');
        await block.waitFor();
        await page.waitForFunction(() => document.querySelector('.chat-message-content pre')?.textContent.includes('{{noise=5}} {noise=6}'));
        assert.equal(await block.locator('.chat-noise-text').count(),3);
        assert.equal(await block.locator('strong .chat-noise-text').count(),1);
        assert.equal(await block.locator('em .chat-noise-text').count(),1);
        const inline = page.locator('.chat-message-content p code .chat-noise-text');
        await inline.waitFor();
        assert.equal((await inline.textContent()).length,4);
        const target = block.locator('.chat-noise-text > span').first();
        await target.scrollIntoViewIfNeeded();
        const initial = await target.textContent();
        assert.equal(initial.length,5);
        await page.waitForFunction(first => { const t = document.querySelector('.chat-message-content pre .chat-noise-text > span')?.textContent; return t?.length === 5 && t !== first; }, initial);
        console.log(JSON.stringify({fencedNoise:true,inlineNoise:true,codeNoiseAnimation:true,codeNoiseLimit:true}));
    } finally { messages = previous; await context.close(); }
}
async function verifyFailedRouteReload() {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
        await setup(context);
        const page = await context.newPage();
        const chatUrl = origin + '/chat/' + sessionId + '?source=fixture#turn';
        let failChatAsset = true;
        await page.route('**/assets/ChatPage-*.js', route => failChatAsset ? route.abort() : route.continue());
        await page.goto(chatUrl);
        await page.getByText(/오류 코드 .* 빌드/).waitFor();
        failChatAsset = false;
        await page.getByRole('button', { name: '다시 불러오기', exact: true }).click();
        await page.locator('.chat-scroll').waitFor();
        const recovered = new URL(page.url());
        assert.equal(recovered.pathname, '/chat/' + sessionId);
        assert.equal(recovered.hash, '#turn');
        assert.equal(recovered.searchParams.get('source'), 'fixture');
        assert(recovered.searchParams.has('__inuchat_reload'));
    } finally {
        await context.close();
    }
}

async function verifySceneLayoutDuringSend() {
    const context = await browser.newContext({ viewport: { width: 412, height: 820 }, hasTouch: true, serviceWorkers: 'block' });
    const previous = { theme: session.theme_override, themes: themeRows, messages };
    try {
        await setup(context);
        session.theme_override = null;
        const palette = { main: '#291b40', mainText: '#ffffff', accent: '#ffe19b', accentText: '#221122' };
        themeRows = [{ id: 'scene-layout-loop', name: 'Current scene', work_id: workId, work_shared: true, dark_colors: palette, light_colors: palette }];
        messages = previous.messages.slice(0, 4).map((message, index) => ({ ...message, content: index === 3 ? 'Current scene. {{theme::Current scene}}' : message.content }));
        const page = await context.newPage();
        const renderErrors = [];
        page.on('pageerror', error => renderErrors.push(error.message));
        page.on('console', message => { if (message.text().includes('[Inuchat] Page rendering failed')) renderErrors.push(message.text()); });
        await page.goto(origin + '/chat/' + sessionId + '?scene-layout-loop-fixture');
        await page.waitForFunction(color => document.querySelector('.chat-composer')?.style.getPropertyValue('--page-bg') === color, palette.main);
        const composer = page.getByPlaceholder('메시지 입력…');
        for (const [turn, button] of ['메시지 전송', '계속'].entries()) {
            if (!turn) await composer.fill('Start the next turn');
            await page.setViewportSize({ width: 412, height: 470 });
            holdGenerationContext = true;
            releaseGenerationContext = undefined;
            const modelsBefore = modelRequests;
            try {
                await page.getByRole('button', { name: button, exact: true }).click();
                const preparing = page.locator('.chat-stream').getByText('대화 준비 중…', { exact: true });
                const failure = page.getByText('화면을 불러오지 못했습니다', { exact: false });
                await preparing.or(failure).first().waitFor({ timeout: 8000 });
                assert.equal(await failure.count(), 0, renderErrors.join('\n'));
                await page.setViewportSize({ width: 412, height: 820 });
                await page.waitForFunction(color => document.querySelector('.chat-composer')?.style.getPropertyValue('--page-bg') === color, palette.main);
                const deadline = Date.now() + 3000;
                while (!releaseGenerationContext && Date.now() < deadline) await page.waitForTimeout(10);
                assert(releaseGenerationContext);
                assert.equal(modelRequests, modelsBefore);
            } finally {
                holdGenerationContext = false;
                releaseGenerationContext?.();
            }
            await page.waitForFunction(count => [...document.querySelectorAll('.chat-message-body')].filter(body =>
                body.textContent?.includes('Generated AI story paragraph')).length === count && !document.querySelector('.chat-stream'), turn + 1);
            assert.equal(modelRequests, modelsBefore + 1);
            assert.deepEqual(renderErrors, []);
        }
        console.log(JSON.stringify({ mobilePreparingLayout: true, identicalSceneColors: true, sentAndContinued: true }));
    } finally {
        session.theme_override = previous.theme;
        themeRows = previous.themes;
        messages = previous.messages;
        await context.close();
    }
}

async function verifyComposerOutline() {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
    try {
        await setup(context);
        await context.addInitScript(()=>localStorage.setItem('inuchat.interface-design.v1','v2'));
        const page = await context.newPage();
        await page.goto(origin+'/chat/'+sessionId);
        const composer=page.locator('.chat-composer'), input=page.getByRole('textbox',{name:'메시지 입력',exact:true});
        await input.waitFor();
        const readGlass=async()=>composer.evaluate(el=>{
            const css=getComputedStyle(el);
            const field=getComputedStyle(el.querySelector('textarea'));
            return {border:css.borderTopColor,borders:['Top','Right','Bottom','Left'].map(side=>css['border'+side+'Color']),outline:css.outlineStyle,shadow:css.boxShadow,fieldOutline:field.outlineStyle,fieldShadow:field.boxShadow};
        });
        const assertGlass=async(expectedBorder)=>{
            await page.waitForFunction(expected=>{
                const element=document.querySelector('.chat-composer');
                if(!element)return false;
                const css=getComputedStyle(element);
                const field=getComputedStyle(element.querySelector('textarea'));
                const sides=['Top','Right','Bottom','Left'].map(side=>css['border'+side+'Color']);
                return sides.every(color=>color!=='rgba(0, 0, 0, 0)'&&color===sides[0]) &&
                    (!expected||sides[0]===expected) &&
                    css.outlineStyle==='none' && css.boxShadow.includes('inset') &&
                    field.outlineStyle==='none' && field.boxShadow==='none';
            },expectedBorder??null,{timeout:5000}).catch(async error=>{
                throw new Error(JSON.stringify(await readGlass()),{cause:error});
            });
        };
        await assertGlass();
        const restingBorder=(await readGlass()).border;
        await input.focus();
        await composer.locator('textarea:focus').waitFor();
        await assertGlass(restingBorder);
        await input.fill('Composer regression');
        await assertGlass(restingBorder);
        await input.blur();
        await assertGlass(restingBorder);
        await page.evaluate(()=>{
            localStorage.setItem('inuchat.interface-design.v1','modern');
            window.dispatchEvent(new Event('inuchat:interface-design-changed'));
        });
        await page.locator('.interface-frame[data-interface=modern]:not([data-v2])').waitFor();
        assert.notEqual(await composer.evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)');
        console.log(JSON.stringify({v2ComposerGlassUnified:true,v2ComposerFocusRingDisabled:true,modernComposerBorderPreserved:true}));
    } finally { await context.close(); }
}

async function verifyChatGradient() {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
    const previous = {theme: session.theme_override, themes: themeRows, messages};
    try {
        await setup(context);
        await context.addInitScript(()=>localStorage.setItem('inuchat.interface-design.v1','v2'));
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        const change = (key,value) => page.evaluate(([key,value])=>{
            localStorage.setItem(key,value);
            window.dispatchEvent(new Event('inuchat:interface-design-changed'));
        },[key,value]);
        const key='inuchat.interface-chat-gradient.v1';
        const bg = () => page.locator('.chat-page').evaluate(el=>getComputedStyle(el).backgroundImage);
        session.theme_override='builtin';
        await page.goto(origin+'/chat/'+sessionId);
        await page.locator('.chat-message').first().waitFor();
        assert.equal(await bg(),'none');
        await change(key,'true');
        await page.locator('.interface-frame[data-chat-gradient]').waitFor();
        assert.match(await bg(),/linear-gradient/);
        const palette = (main,accent) => ({main,mainText:'#ffffff',accent,accentText:'#221122'});
        const earlier = palette('#314256','#55aaff'), later = palette('#453854','#eebb66');
        session.theme_override=null;
        themeRows=[earlier,later].map((colors,index)=>({id:'gradient-'+index,name:index?'Later':'Earlier',work_id:workId,work_shared:true,dark_colors:colors,light_colors:colors}));
        messages=previous.messages.slice(0,12).map((m,index)=>({...m,is_active_variant:true,is_hidden:false,generation_status:'complete',role:index%2?'assistant':'user',turn_index:Math.floor(index/2)+1,content:'Scene gradient fixture.\n\n'.repeat(12)+(index===1?'{{theme::Earlier}}':index===9?'{{theme::Later}}':'')}));
        await page.reload();
        const boundary=page.locator('[data-scene-row="'+messages[9].id+'"]');
        await page.waitForFunction(id=>document.querySelector('[data-scene-row="'+id+'"]')?.style.getPropertyValue('--scene-from-accent')==='#55aaff',messages[9].id);
        const styles=await boundary.evaluate(row=>({current:getComputedStyle(row,'::before').backgroundImage,previous:getComputedStyle(row,'::after').backgroundImage,mask:getComputedStyle(row,'::after').maskImage}));
        assert.match(styles.current,/69, 56, 84/);
        assert.match(styles.previous,/49, 66, 86/);
        assert.match(styles.mask,/linear-gradient/);
        const scroll=page.locator('.chat-scroll');
        await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
        await page.waitForFunction(()=>document.querySelector('.chat-page')?.style.getPropertyValue('--chat-gradient-bottom-accent')==='#eebb66');
        await boundary.evaluate(row=>{const viewport=row.closest('.chat-scroll');viewport.scrollTop+=row.getBoundingClientRect().top-viewport.getBoundingClientRect().top-viewport.clientHeight/2;});
        await page.waitForFunction(()=>document.querySelector('.chat-page')?.style.getPropertyValue('--chat-gradient-top-accent')==='#55aaff');
        await change(key,'false');
        await page.locator('.interface-frame[data-chat-gradient]').waitFor({state:'detached'});
        assert.equal(await bg(),'none');
        assert.equal(await boundary.evaluate(row=>getComputedStyle(row,'::after').content),'none');
        await change(key,'true');
        await change('inuchat.interface-design.v1','modern');
        await page.locator('.interface-frame:not([data-v2]):not([data-chat-gradient])').waitFor();
        assert.equal(await bg(),'none');
        await change('inuchat.interface-design.v1','legacy');
        await page.locator('.interface-frame[data-v2][data-chat-gradient]').waitFor();
        await change('inuchat.interface-design.v1','v2');
        await page.locator('.interface-frame[data-chat-gradient]').waitFor();
        assert.match(await bg(),/linear-gradient/);
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({gradientDefaultOff:true,gradientToggle:true,sceneGradientTransition:true,sceneEdges:true,oldModesPreserved:true}));
    } finally {
        session.theme_override=previous.theme;themeRows=previous.themes;messages=previous.messages;await context.close();
    }
}

async function verifyPersonaOrderAndWeather() {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const previousMessages = messages;
    const previousMode = session.stage_mode;
    try {
        await setup(context);
        const personas = ['하늘', '나래', '연우'].map((name, i) => ({
            id: 'persona-' + i, name, description: '테스트 페르소나 ' + (i + 1), is_default: i === 0, user_id: userId,
        }));
        let saves = 0;
        await context.route('https://loading-check.test/rest/v1/personas?*', route => route.fulfill({ json: personas }));
        await context.route('https://loading-check.test/rest/v1/rpc/reorder_personas', route => {
            const { expected_ids, ordered_ids } = route.request().postDataJSON();
            assert.deepEqual(expected_ids, personas.map(p => p.id));
            assert.deepEqual(ordered_ids, ['persona-1', 'persona-0', 'persona-2']);
            if (++saves === 1) return route.fulfill({ status: 503, json: { message: 'offline' } });
            personas.forEach(p => { p.sort_order = ordered_ids.indexOf(p.id) + 1; });
            return route.fulfill({ status: 204 });
        });
        const page = await context.newPage();
        const section = page.locator('.my-personas');
        const click = name => section.getByRole('button', { name, exact: true }).click();
        const names = () => section.locator('li p.font-semibold').allTextContents();
        await page.goto(origin + '/my');
        await click('순서 변경');
        assert(await section.getByLabel('하늘 위로 이동').isDisabled());
        assert(await section.getByLabel('연우 아래로 이동').isDisabled());
        await click('하늘 아래로 이동');
        await click('취소');
        assert.equal(saves, 0);
        assert.deepEqual(await names(), ['하늘', '나래', '연우']);
        await click('순서 변경');
        await click('나래 위로 이동');
        await click('저장');
        await section.getByRole('alert').waitFor();
        assert.deepEqual(await names(), ['나래', '하늘', '연우']);
        await click('저장');
        await section.getByText('순서 변경').waitFor();
        await page.reload();
        await section.getByText('순서 변경').waitFor();
        assert.deepEqual(await names(), ['나래', '하늘', '연우']);
        assert(await section.locator('li').nth(1).getByText('기본', { exact: true }).isVisible());

        session.stage_mode = 'stage';
        messages = [{ ...previousMessages.at(-1), content: '{{fx::rain, sparkle, embers}}\n**하늘** | "비가 온다."\n\n{{fx::clear}}\n*다시 개었다.*' }];
        await page.goto(origin + '/chat/' + sessionId);
        const canvas = page.locator('.stage-particle-canvas');
        await canvas.waitFor();
        assert(await canvas.evaluate(el => {
            const z = selector => Number(getComputedStyle(document.querySelector(selector)).zIndex);
            const storm = getComputedStyle(document.querySelector('.stage-bg-layer'), '::before');
            return z('.stage-particle-canvas') > z('.stage-standing-layer') && storm.backdropFilter.includes('blur');
        }));
        await page.getByLabel('세션 메뉴 열기').click();
        const options = page.locator('select[aria-label="페르소나 선택"] option');
        await options.nth(3).waitFor({ state: 'attached' });
        assert.deepEqual((await options.allTextContents()).slice(1), ['나래', '하늘', '연우']);
        await page.getByLabel('세션 메뉴 닫기').first().click();
        await page.locator('.session-menu').waitFor({ state: 'detached' });
        await page.getByLabel('마지막 컷으로 건너뛰기').click();
        await canvas.waitFor({ state: 'detached' });
        assert.equal(await page.locator('.fx-rain, .fx-embers').count(), 0);
        console.log('Persona order, cancel, retry, reload, session picker, foreground weather and clear passed.');
    } finally {
        messages = previousMessages;
        if (previousMode === undefined) delete session.stage_mode;
        else session.stage_mode = previousMode;
        await context.close();
    }
}

async function verifyFlatChatHeader() {
    for (const width of [390, 1280]) {
        const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
        try {
            await setup(context);
            await context.addInitScript(() => {
                localStorage.setItem('inuchat.interface-design.v1', 'modern');
                localStorage.setItem('inuchat.interface-chat-gradient.v1', 'false');
            });
            const page = await context.newPage();
            const pageErrors = [];
            page.on('pageerror', error => pageErrors.push(error.message));
            await page.goto(origin + '/chat/' + sessionId);
            const header = page.locator('.chat-header'), scroll = page.locator('.chat-scroll');
            const menu = page.getByRole('button', { name: '세션 메뉴 열기', exact: true });
            await menu.waitFor();
            await page.waitForFunction(() => !document.querySelector('.chat-header button[disabled]'));
            const read = () => header.evaluate(el => {
                const viewport = document.querySelector('.chat-scroll');
                const composer = document.querySelector('.chat-composer');
                const css = getComputedStyle(el), bounds = el.getBoundingClientRect(), scroller = viewport.getBoundingClientRect();
                return { background: css.backgroundColor, blur: css.backdropFilter,
                    overlap: bounds.bottom - scroller.top, padding: getComputedStyle(viewport).paddingTop,
                    scrollInset: getComputedStyle(viewport).scrollPaddingTop,
                    composerBlur: composer ? getComputedStyle(composer).backdropFilter : null,
                    headerTop: bounds.top };
            });
            const sidebarToggle = page.locator('.desktop-sidebar [aria-keyshortcuts="M"]');
            const expanded = () => sidebarToggle.getAttribute('aria-expanded');
            await page.keyboard.press('m');
            assert.equal(await expanded(), 'false', 'M collapses desktop navigation and leaves hidden mobile navigation alone');
            await page.keyboard.press('m');
            assert.equal(await expanded(), String(width === 1280));
            if (width === 1280) {
                await page.keyboard.press('Control+m');
                await page.keyboard.press('Shift+m');
                await page.locator('body').dispatchEvent('keydown', { key: 'm', code: 'KeyM', isComposing: true });
                await page.locator('body').dispatchEvent('keydown', { key: 'm', code: 'KeyM', repeat: true });
                const input = page.getByRole('textbox', { name: '메시지 입력', exact: true });
                await input.press('m');
                assert.equal(await input.inputValue(), 'm');
                assert.equal(await expanded(), 'true');
                await input.fill('');
                await input.blur();
            }
            const flat = await read();
            assert.match(flat.background, /0\.78/);
            assert.equal(flat.blur, 'blur(10px)');
            assert.equal(flat.overlap, 49);
            assert.equal(flat.padding, '70px');
            assert.equal(flat.scrollInset, '49px');
            assert.equal(flat.composerBlur, 'none', 'Flat composer remains Flat');
            await scroll.evaluate(el => el.scrollTop = 0);
            assert(await scroll.locator('.chat-message').first().evaluate(el => el.getBoundingClientRect().top > document.querySelector('.chat-header').getBoundingClientRect().bottom));
            await scroll.evaluate(el => el.scrollTop = 350);
            assert.equal((await read()).headerTop, flat.headerTop, 'header stays put while history scrolls underneath');
            // Verify notices aren't obscured by the new overlap.
            await header.evaluate(el => {
                const status = document.createElement('div');
                status.id = 'header-status-fixture';
                status.textContent = 'Status';
                status.style.height = '30px';
                el.after(status);
            });
            assert((await read()).overlap <= 0);
            await page.locator('#header-status-fixture').evaluate(el => el.remove());
            await menu.click();
            await page.getByRole('dialog', { name: '세션 메뉴', exact: true }).waitFor();
            await page.keyboard.press('m');
            assert.equal(await expanded(), String(width === 1280), 'menu dialog blocks the sidebar shortcut');
            await page.goto(origin + '/chat/' + sessionId);
            await menu.waitFor();
            await page.waitForFunction(() => !document.querySelector('.chat-header button[disabled]'));
            await page.evaluate(() => {
                localStorage.setItem('inuchat.interface-design.v1', 'v2');
                window.dispatchEvent(new Event('inuchat:interface-design-changed'));
            });
            await page.locator('.interface-frame[data-v2]').waitFor();
            const liquid = await read();
            assert.equal(liquid.background, flat.background);
            assert.equal(liquid.blur, flat.blur);
            assert.notEqual(liquid.composerBlur, flat.composerBlur, 'Liquid composer remains Liquid');
            if (width === 1280) {
                await page.getByRole('button', { name: '시네마 모드로 전환' }).click();
                await page.locator('[data-stage-mode]').waitFor();
                await page.keyboard.press('m');
                assert.equal(await expanded(), 'false');
                await page.keyboard.press('m');
                assert.equal(await expanded(), 'true');
            }
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    console.log(JSON.stringify({ flatHeaderGlass: true, mobileAndDesktop: true, headerActions: true, noticesPreserved: true, composersUnchanged: true }));
}

if (sceneLoopOnly || composerOnly || gradientOnly || headerOnly || cinemaOnly) {
    try { if(cinemaOnly) await verifyPersonaOrderAndWeather(); else if(headerOnly) await verifyFlatChatHeader(); else if(gradientOnly) await verifyChatGradient(); else if(composerOnly) await verifyComposerOutline(); else await verifySceneLayoutDuringSend(); }
    finally { await browser.close(); await new Promise(resolve => server.close(resolve)); await rm(base, { recursive: true, force: true }); }
    process.exit(0);
}

try {
    await verifyPersonaOrderAndWeather();
    await verifyFlatChatHeader();
    // Exclude requests made by the independent cinema and header fixtures.
    const routeStart = requests.length;
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await setup(context);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    delayCreators = baseline ? 0 : 2000;
    const worksStart=Date.now();
    await page.goto(origin + '/works');
    await page.locator('.works-grid').getByText('Test work', { exact: true }).first().waitFor();
    const worksMs=Date.now()-worksStart;
    if(!baseline)assert(worksMs<1500,'work cards must not wait two seconds for author names');
    delayCreators=0;
    console.log(JSON.stringify({workListMs:worksMs,optionalAuthorDelayMs:baseline?0:2000}));
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    delayCounts = 2000;
    const start = Date.now();
    await page.getByRole('link', { name: '채팅방', exact: true }).first().click();
    await page.locator('.session-list').getByText('Test room', { exact: true }).waitFor();
    const listMs = Date.now() - start;
    await page.getByRole('link', { name: '작품', exact: true }).first().click();
    await page.getByText('Test work', { exact: true }).first().waitFor();
    const sidebarReloads = requests.slice(routeStart).filter(r => r.path === 'sessions' && r.search.includes('limit=8')).length;
    // The previous build remains open while the server and worker update.
    version = 'v2';
    const workerState = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const old = r.active; await r.update(); const until = Date.now() + 15000; while (Date.now() < until) {
        if (r.waiting)
            return 'waiting';
        if (r.active !== old && r.active?.state === 'activated')
            return 'activated';
        await new Promise(resolve => setTimeout(resolve, 50));
    } return 'timeout'; });
    if (!baseline) {
        const entry = await context.newPage();
        try {
            const online = await entry.goto(origin + '/');
            assert.equal(await online.text(), await readFile(base + '/' + label + '/v2/index.html', 'utf8'),
                'an online installed launch must use the current build while the old worker is active');
            appEntryUnavailable = true;
            const offline = await entry.goto(origin + '/');
            assert.equal(await offline.text(), await readFile(base + '/' + label + '/v1/index.html', 'utf8'),
                'the active worker must still have a compatible entry when the network fails');
        } finally {
            appEntryUnavailable = false;
            await entry.close();
        }
        await verifyFailedRouteReload();
        console.log(JSON.stringify({ onlineInstalledAppUsesLatestEntry: true, offlineEntryFallback: true, failedRouteReloadRecovery: true }));
    }
    await page.getByRole('link', { name: '채팅방', exact: true }).first().click();
    await page.locator('.session-list').getByText('Test room', { exact: true }).waitFor();
    if (!baseline) failMessagePageRequests = 1;
    const beforeRoomRead = requests.length;
    await page.locator('.session-list a').first().click();
    if (baseline) {
        await page.getByRole('alert').filter({ hasText: '화면을 불러오지 못했습니다' }).waitFor();
        assert.equal(workerState, 'activated');
        assert(failedAssets.some(p => p.includes('ChatPage')));
    }
    else {
        await page.locator('.chat-scroll').waitFor();
        await page.getByRole('status', { name: '앱 업데이트 안내' }).waitFor();
        await page.getByRole('status', { name: '앱 업데이트 안내' }).getByRole('button', { name: '확인', exact: true }).click();
        const pageReads = requests.slice(beforeRoomRead).filter(r => r.path === 'rpc/session_message_page');
        assert.equal(pageReads.length, 2, 'one failed message read must recover without leaving the room');
        assert(pageReads.every(r => r.method === 'GET' && !new URLSearchParams(r.search).has('before_turn')));
        assert.equal(workerState, 'waiting');
        assert.equal(await page.getByRole('alert').count(), 0);
        assert(listMs < 1200, 'counts must not block the room list');
        assert.equal(sidebarReloads, 1, 'route changes must not refetch a fresh sidebar');
        assert.equal(requests.slice(beforeRoomRead).filter(r => r.path === 'sessions' && r.method === 'PATCH').length, 0, 'opening a room must not rewrite its model settings');
    }
    const result = { label, listMs, sidebarReloads, workerState, failedAssets, errors };
    console.log(JSON.stringify(result));
    if (!baseline) {
        const scroller = page.locator('.chat-scroll');
        await page.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        await page.waitForTimeout(100);
        await scroller.evaluate(e => { e.scrollTop = e.scrollHeight - e.clientHeight - 40; });
        await page.waitForTimeout(100);
        const top = await scroller.evaluate(e => e.scrollTop);
        const message = page.locator('.chat-message').last();
        const editStart = requests.length;
        editConnectionFailure = 'after';
        await message.getByRole('button', { name: '메시지 편집', exact: true }).click();
        const editScroll = [{stage:'clicked',top:await scroller.evaluate(e=>e.scrollTop)}];
        await message.locator('textarea').fill(('Edited story line.\n\n').repeat(20));
        editScroll.push({stage:'filled',top:await scroller.evaluate(e=>e.scrollTop)});
        await message.getByRole('button', { name: '저장', exact: true }).click();
        editScroll.push({stage:'saved',top:await scroller.evaluate(e=>e.scrollTop)});
        await message.locator('textarea').waitFor({ state: 'hidden' });
        await page.waitForTimeout(100);
        const afterEdit = await scroller.evaluate(e => e.scrollTop);
        assert(Math.abs(afterEdit - top) < 3, `edit moved scroll ${top} -> ${afterEdit}: ${JSON.stringify(editScroll)}`);
        assert.equal(requests.slice(editStart).filter(r => r.path === 'rpc/mutate_session_message').length, 2, 'a lost edit acknowledgement is recovered through an idempotent transaction');
        const secondEditStart = requests.length;
        editConnectionFailure = 'before';
        await message.getByRole('button', { name: '메시지 편집', exact: true }).click();
        await message.locator('textarea').fill(('Second edited story line.\n\n').repeat(20));
        await message.getByRole('button', { name: '저장', exact: true }).click();
        await message.locator('textarea').waitFor({ state: 'hidden' });
        assert.equal(requests.slice(secondEditStart).filter(r => r.path === 'rpc/mutate_session_message').length, 2, 'an uncommitted edit gets one guarded retry');
        console.log(JSON.stringify({ lostEditAcknowledgementRecovery: true, unsentEditRecovery: true, waitingVersionNotice: true }));
        console.log(JSON.stringify({ scrollEdit: { before: top, after: afterEdit } }));
        await scroller.evaluate(e => { e.scrollTop = 200; });
        await page.waitForTimeout(100);
        await page.getByPlaceholder('메시지 입력…').fill('Generate a test response');
        failContextRequests = 1;
        const beforeGenerationRead = requests.length;
        const rowsBeforeGeneration = messages.length;
        const modelsBefore = modelRequests;
        await page.getByRole('button', { name: '메시지 전송', exact: true }).click();
        await page.locator('.chat-message').last().getByText(/Generated AI story paragraph/).first().waitFor({ timeout: 15000 });
        await page.locator('.chat-message').last().getByText(/streamed nested spoiler/).waitFor();
        assert.equal(await page.getByText('서식을 표시할 수 없어 원문을 보여드려요.').count(), 0);
        await page.waitForFunction(() => !document.querySelector('.chat-stream'));
        await page.waitForTimeout(100);
        const afterGeneration = await scroller.evaluate(e => e.scrollTop);
        const sendRequests = requests.slice(beforeGenerationRead);
        assert.equal(sendRequests.filter(r => r.path === 'rpc/session_generation_context').length, 2);
        assert(sendRequests.filter(r => r.path === 'rpc/session_generation_context').every(r => r.method === 'GET'));
        assert.equal(sendRequests.filter(r => r.path === 'rpc/begin_session_response').length, 1, 'one atomic user/assistant claim');
        assert.equal(sendRequests.filter(r => r.path === 'messages' && r.method === 'POST').length, 0, 'turn creation has no client partial writes');
        assert.equal(messages.length, rowsBeforeGeneration + 2, 'exactly one user row and one assistant row');
        assert.equal(modelRequests - modelsBefore, 1, 'a recovered context read must call the model exactly once');
        assert(Math.abs(afterGeneration - 200) < 3, `generation moved scroll 200 -> ${afterGeneration}`);
        console.log(JSON.stringify({ scrollGeneration: { before: 200, after: afterGeneration } }));
        // Exhausted read retries must restore the draft, release the send lock,
        // and leave persisted messages/model billing untouched.
        failContextRequests = 20;
        const beforeOutage = requests.length, paidBeforeOutage = modelRequests;
        await page.getByPlaceholder('메시지 입력…').fill('Keep this draft after an outage');
        await page.getByRole('button', { name: '메시지 전송', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('textarea[aria-label="메시지 입력"]')?.value === 'Keep this draft after an outage', undefined, { timeout: 15000 });
        await page.getByRole('button', { name: '메시지 전송', exact: true }).waitFor();
        const outageRequests = requests.slice(beforeOutage);
        assert.equal(outageRequests.filter(r => r.path === 'rpc/session_generation_context').length, 4);
        assert.equal(outageRequests.filter(r => r.path === 'messages' && r.method !== 'GET').length, 0);
        assert.equal(modelRequests, paidBeforeOutage);
        failContextRequests = 0;
        console.log(JSON.stringify({ messageReadRecovery: true, contextReadRecovery: true, singleModelCall: true, boundedOutageDraftRestore: true }));
        await page.getByRole('button', { name: '세션 메뉴 열기' }).click();
        const timeline = page.locator('.inu-timeline');
        for (let i=0;i<3;i++) {
            await page.locator('.inu-tabs button').nth(1).click();
            assert.equal(await timeline.count(),0);
            await page.locator('#session-tab-chat').click();
            assert.equal(await timeline.count(),1);
        }
        await timeline.getByText('Shared branch memo', { exact: false }).waitFor();
        const dot = (roomId, turn) => timeline.locator(`[data-timeline-dot="${roomId}:${turn}"]`);
        const mainEnd = dot(sessionId, 70);
        const tiedBranch = dot(timelineBranch, 70);
        assert.equal((await tiedBranch.boundingBox()).y, (await mainEnd.boundingBox()).y, 'equal turns share a row');
        await tiedBranch.click();
        await timeline.getByRole('button', { name: '끝점 색', exact: true }).click();
        await timeline.getByRole('radio', { name: '옐로', exact: true }).check();
        await timeline.getByRole('button', { name: '끝점 색 저장', exact: true }).click();
        await timeline.locator(`[data-timeline-dot="${timelineBranch}:70"][data-note-color="yellow"]`).waitFor();
        await timeline.getByRole('button', { name: '끝점 메모', exact: true }).click();
        await timeline.getByRole('textbox', { name: '끝점 메모', exact: true }).fill('다음 장면 준비');
        await timeline.getByRole('button', { name: '끝점 메모 저장', exact: true }).click();
        await timeline.getByRole('button', { name: 'Timeline branch · 70턴 · 다음 장면 준비', exact: true }).waitFor();
        assert.equal(timelineNotes.some(note => note.session_id === timelineBranch && note.turn_index === 70), false);
        await timeline.getByRole('button', { name: '메모', exact: true }).click();
        assert.equal(await timeline.getByRole('textbox', { name: '메모', exact: true }).inputValue(), '다음 장면 준비');
        await timeline.getByRole('radio', { name: '시안', exact: true }).check();
        await timeline.getByRole('button', { name: '메모 저장', exact: true }).click();
        await timeline.getByRole('button', { name: '메모 저장', exact: true }).waitFor({ state: 'hidden' });
        assert(timelineNotes.some(note => note.session_id === timelineBranch && note.turn_index === 70 && note.content === '다음 장면 준비'));
        timelineBranchTurn = 71;
        const branchEnd = dot(timelineBranch, 71);
        await branchEnd.waitFor({ timeout: 10000 });
        assert.equal(await branchEnd.getAttribute('data-note-color'), 'yellow');
        assert.equal(await tiedBranch.getAttribute('data-note-color'), 'cyan', 'the fixed point keeps its own color after the endpoint moves');
        await timeline.getByRole('button', { name: 'Timeline branch · 70턴 · 다음 장면 준비', exact: true }).waitFor();
        await timeline.getByRole('button', { name: 'Timeline branch · 71턴 · 다음 장면 준비', exact: true }).waitFor();
        assert((await branchEnd.boundingBox()).y > (await mainEnd.boundingBox()).y, 'a longer branch extends past the main end in side layout');
        await branchEnd.click();
        await timeline.getByRole('button', { name: '시간선 이동', exact: true }).waitFor();
        assert.equal(await timeline.getByRole('button', { name: '턴으로 이동', exact: true }).count(), 0);
        await branchEnd.click();
        assert.equal(await timeline.locator('.inu-timeline-detail').count(), 0);
        const branchLine = timeline.getByRole('button', { name: 'Timeline branch 시간선', exact: true });
        await branchLine.focus();
        await branchLine.press('Enter');
        await timeline.locator('.inu-timeline-detail').getByText('Timeline branch', { exact: true }).waitFor();
        await timeline.getByRole('button', { name: '선 색', exact: true }).click();
        await timeline.getByRole('radio', { name: '마젠타', exact: true }).check();
        await timeline.getByRole('button', { name: '선 색 저장', exact: true }).click();
        const coloredLine = timeline.locator('path[data-line-color="magenta"]');
        await coloredLine.waitFor({ state: 'attached' });
        assert.equal(await coloredLine.evaluate(path => getComputedStyle(path).stroke), 'rgb(214, 64, 168)');
        assert.equal(await dot(timelineBranch, 69).getAttribute('data-line-color'), 'magenta');
        assert.equal(await tiedBranch.getAttribute('data-line-color'), null);
        assert.equal(await branchEnd.getAttribute('data-note-color'), 'yellow');
        assert.equal(await mainEnd.getAttribute('data-line-color'), null);
        await branchLine.press('Enter');
        assert.equal(await timeline.locator('.inu-timeline-detail').count(), 0);
        const noteToDelete = timeline.getByRole('button', { name: 'Timeline branch · 67턴 · Branch note to delete' });
        await noteToDelete.click();
        await timeline.getByRole('button', { name: '메모', exact: true }).click();
        const deleteMemo = timeline.getByRole('button', { name: '메모 삭제', exact: true });
        const deleteConfirm = page.getByRole('dialog', { name: '턴 메모를 삭제할까요?', exact: true });
        await deleteMemo.click();
        await deleteConfirm.getByRole('button', { name: '취소', exact: true }).click();
        assert.equal(await requests.filter(request => request.path === 'rpc/delete_session_timeline_note').length, 0);
        await noteToDelete.waitFor();
        await deleteMemo.click();
        await deleteConfirm.getByRole('button', { name: '삭제', exact: true }).click();
        await noteToDelete.waitFor({ state: 'hidden' });
        await timeline.getByText('Shared branch memo', { exact: false }).waitFor();
        await timeline.getByRole('button', { name: '턴 메모', exact: true }).click();
        await timeline.getByLabel('턴', { exact: true }).fill('1');
        assert.equal(await deleteMemo.count(), 0, 'an unsaved note has no delete action');
        await timeline.getByRole('radio', { name: '시안', exact: true }).check();
        await timeline.getByRole('checkbox', { name: '다음 점까지 선에도 적용', exact: true }).check();
        await timeline.getByRole('button', { name: '메모 저장', exact: true }).click();
        await timeline.locator(`[data-timeline-dot="${sessionId}:1"][data-note-color="cyan"]`).waitFor();
        await timeline.locator('path[data-note-color="cyan"]').waitFor({ state: 'attached' });
        const coloredEnd = await timeline.locator('path[data-note-color="cyan"]').evaluate(path => {
            return path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM()).y;
        });
        const nextDot = await dot(sessionId, 65).boundingBox();
        assert(Math.abs(coloredEnd - nextDot.y - nextDot.height / 2) < 1, 'the color ends at the next point on the same route');
        await timeline.getByRole('button', { name: '메모', exact: true }).click();
        assert(await timeline.getByRole('radio', { name: '시안', exact: true }).isChecked());
        assert(await timeline.getByRole('checkbox', { name: '다음 점까지 선에도 적용', exact: true }).isChecked());
        await timeline.getByRole('button', { name: '취소', exact: true }).click();
        await timeline.getByRole('button', { name: '턴으로 이동', exact: true }).click();
        await page.locator('.session-menu').waitFor({ state: 'hidden' });
        await page.waitForFunction(() => {
            const chat = document.querySelector('.chat-scroll'), turn = chat?.querySelector('[data-timeline-turn="1"]');
            const inset = chat ? parseFloat(getComputedStyle(chat).scrollPaddingTop) || 0 : 0;
            return turn && Math.abs(turn.getBoundingClientRect().top - chat.getBoundingClientRect().top - inset) < 20;
        });
        await page.getByRole('button', { name: '세션 메뉴 열기' }).click();
        await page.getByLabel('추가할 작품 검색', { exact: true }).fill('明治ロマン');
        await page.getByText('Japanese unlisted work', { exact: true }).waitFor();
        const searchRequest = requests.findLast(r => r.path === 'works' && new URLSearchParams(r.search).has('title'));
        assert(!new URLSearchParams(searchRequest.search).has('or'), 'actual admin drawer must include unlisted titles');
        console.log(JSON.stringify({ multilingualAdminSearch: true }));
        await page.goto(origin + '/settings');
        await page.getByRole('button', { name: /^중앙형/ }).click();
        await page.reload();
        assert.equal(await page.getByRole('button', { name: /^중앙형/ }).getAttribute('aria-pressed'), 'true');
        await page.goto(origin + '/chat/' + sessionId);
        await page.getByRole('button', { name: '세션 메뉴 열기' }).click();
        const centered = page.locator('.inu-timeline-graph[data-layout="center"]');
        await centered.getByText('Shared branch memo', { exact: false }).waitFor();
        const mainMemo = centered.getByRole('button', { name: 'Test room · 69턴 · Shared main turn memo', exact: true });
        const branchMemo = centered.getByRole('button', { name: 'Timeline branch · 69턴 · Shared branch memo', exact: true });
        const viewport = page.viewportSize();
        await page.setViewportSize({ width: 390, height: 844 });
        const sharedTurn = await mainMemo.evaluate((main, branchName) => {
            const row = main.closest('.inu-timeline-center-row');
            const branch = [...row.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === branchName);
            if (!branch) return false;
            const markers = [...row.querySelectorAll('[data-timeline-dot]')].map(dot => dot.getBoundingClientRect());
            return main.getBoundingClientRect().right < Math.min(...markers.map(dot => dot.left))
                && branch.getBoundingClientRect().left > Math.max(...markers.map(dot => dot.right));
        }, await branchMemo.getAttribute('aria-label'));
        assert(sharedTurn, 'same-turn notes use opposite columns outside the rails');
        await mainMemo.click();
        await timeline.locator('.inu-timeline-detail').getByText('Test room', { exact: true }).waitFor();
        await mainMemo.click();
        await page.setViewportSize(viewport);
        for (const [id, title, turn, side] of [
            [timelineBranch, 'Timeline branch', 65, 'right'],
            [timelineLeftBranch, 'Timeline left branch', 68, 'left'],
        ]) {
            const parent = await dot(sessionId, turn).boundingBox();
            const branch = await dot(id, turn).boundingBox();
            const target = centered.getByRole('button', { name: title + ' 시간선', exact: true });
            const memo = centered.getByRole('button', { name: new RegExp(`^${title} · ${turn}턴 ·`) });
            const text = await memo.boundingBox();
            assert(branch.y > parent.y, 'the same-turn fork curves down from its parent');
            assert((await target.getAttribute('d')).includes(' C'), 'the fork uses a curved segment');
            assert(Math.abs(text.y + 17 - branch.y) < 1, 'the memo sits beside its own branch point');
            assert(side === 'left' ? text.x + text.width < branch.x && branch.x < parent.x
                : text.x > branch.x + branch.width && branch.x > parent.x, 'the memo sits on the same side as its branch');
        }
        const centeredLine = centered.getByRole('button', { name: 'Timeline branch 시간선', exact: true });
        await centeredLine.waitFor();
        const hit = await centeredLine.evaluate(path => {
            for (let offset = 4; offset < path.getTotalLength() - 4; offset += 4) {
                const p = path.getPointAtLength(offset).matrixTransform(path.getScreenCTM());
                if (document.elementFromPoint(p.x, p.y) === path) return { x: p.x, y: p.y };
            }
            return null;
        });
        assert.ok(hit, 'the center rail is tappable between turn markers');
        await page.mouse.click(hit.x, hit.y);
        await timeline.locator('.inu-timeline-detail').getByText('Timeline branch', { exact: true }).waitFor();
        assert.equal(await centered.locator('.inu-timeline-center-row').count() > 0, true);
        assert((await branchEnd.boundingBox()).y > (await mainEnd.boundingBox()).y, 'a longer branch extends past the main end in center layout');
        await branchEnd.click();
        await timeline.getByRole('button', { name: '시간선 이동', exact: true }).click();
        await page.waitForURL(origin + '/chat/' + timelineBranch);
        assert.equal(await page.evaluate(() => history.state.usr.timelineTurn), undefined);

        for (const layout of ['center', 'side']) {
            if (layout === 'side') {
                await page.goto(origin + '/settings');
                await page.getByRole('button', { name: /^측면형/ }).click();
            }
            timelineHasBranch = true;
            timelineMainId = layout === 'center' ? timelineBranch : timelineLeftBranch;
            const newMainTurn = layout === 'center' ? 71 : 68;
            const splitTurn = layout === 'center' ? 65 : 68;
            await page.goto(origin + '/chat/' + sessionId);
            await page.getByRole('button', { name: '세션 메뉴 열기' }).click();
            const mainMarker = await dot(timelineMainId, newMainTurn).boundingBox();
            const splitMarker = await dot(sessionId, splitTurn).boundingBox();
            const formerEnd = await mainEnd.boundingBox();
            assert.equal(mainMarker.x, splitMarker.x, 'the chosen main continues straight past the fork');
            assert.notEqual(formerEnd.x, mainMarker.x, 'the former main continues on a side track');
            const formerRoute = timeline.getByRole('button', { name: 'Test room 분기 이후 시간선', exact: true });
            const formerOrigin = await formerRoute.evaluate(path => {
                const origin = path.getPointAtLength(0).matrixTransform(path.getScreenCTM());
                return { x: origin.x, y: origin.y };
            });
            assert(Math.abs(formerOrigin.x - splitMarker.x - splitMarker.width / 2) < 1);
            assert(Math.abs(formerOrigin.y - splitMarker.y - splitMarker.height / 2) < 1);
            const mainPaths = timeline.locator('.inu-timeline-main:not([data-note-color])');
            assert.equal(await mainPaths.count(), 2);
            const straight = await mainPaths.evaluateAll(paths => paths.every(path => !path.getAttribute('d').includes(' C')));
            assert(straight, 'every segment of the main line is straight');

            timelineHasBranch = false;
            await page.goto(origin + '/chat/' + sessionId);
            await page.getByRole('button', { name: '세션 메뉴 열기' }).click();
            const graph = timeline.locator(`.inu-timeline-graph[data-layout="${layout}"]`);
            const markers = await graph.locator('.inu-timeline-start').evaluate(start => {
                const end = start.closest('.inu-timeline-graph').querySelector('[data-timeline-dot]');
                const first = start.getBoundingClientRect();
                const last = end.getBoundingClientRect();
                return {
                    gap: last.top - first.top,
                    aligned: Math.abs(last.left - first.left) < 1,
                    sameSize: last.width === first.width,
                    sameColor: getComputedStyle(start).fill === getComputedStyle(end).backgroundColor,
                };
            });
            assert(markers.gap >= 48 && markers.aligned && markers.sameSize && markers.sameColor, JSON.stringify({ layout, markers }));
        }
        console.log(JSON.stringify({ timelineLayoutPersistsGlobally: true, branchEndOpensSession: true, standaloneTimelineMarkers: true, timelineFollowsTurnOrder: true, centeredForksCurveBesideMemos: true, promotedMainStaysStraight: true, savedBranchNoteDeletion: true, centeredMemosShareRows: true }));
    }
    await context.close();
    if (!baseline) {
        // Legacy navigation remains usable after an actual missing route chunk.
        // Counts are optional even when the RPC fails rather than merely waits.
        const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
        await setup(mobile);
        await mobile.addInitScript(() => localStorage.setItem('inuchat.interface-design.v1', 'legacy'));
        await mobile.route('https://loading-check.test/rest/v1/rpc/session_conversation_counts', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'temporary count failure' }) }));
        await mobile.route('**/assets/SearchPage-*.js', route => route.abort());
        await mobile.route('**/assets/CreatePage-*.js', route => route.abort());
        const mobilePage = await mobile.newPage();
        await mobilePage.goto(origin + '/sessions');
        await mobilePage.locator('.session-list').getByText('Test room', { exact: true }).waitFor();
        await mobilePage.getByText('대화 수를 불러오지 못했습니다.', { exact: false }).waitFor();
        assert.equal(await mobilePage.getByText('아직 플레이한 채팅방이 없습니다.', { exact: true }).count(), 0);
        await mobilePage.getByRole('link', { name: /작품·유저 검색/ }).click();
        await mobilePage.getByRole('alert').filter({ hasText: '화면을 불러오지 못했습니다' }).waitFor();
        await mobilePage.getByRole('link', { name: '작품 목록', exact: true }).click();
        await mobilePage.getByRole('link', { name: '제작', exact: true }).click();
        await mobilePage.getByRole('alert').filter({ hasText: '화면을 불러오지 못했습니다' }).waitFor();
        await mobilePage.getByRole('link', { name: '작품', exact: true }).click();
        await mobilePage.getByRole('link', { name: 'Test work', exact: true }).last().click();
        await mobilePage.getByRole('heading', { name: 'Test work', exact: true }).waitFor();
        const detail = requests.findLast(r => r.path === 'works' && new URLSearchParams(r.search).get('id') === 'eq.' + workId);
        assert(!new URLSearchParams(detail.search).get('select').includes('*'), 'work details must not download unused prompt bodies');
        console.log(JSON.stringify({ mobileLegacyRecovery: true, optionalCountFailure: true, metadataOnlyWorkDetail: true }));
        await mobile.close();
        const recovery = await browser.newContext({ serviceWorkers: 'block' });
        await setup(recovery);
        const recoveryPage = await recovery.newPage();
        failMessagePageRequests = 20;
        const readStart = requests.length;
        await recoveryPage.goto(origin + '/chat/' + sessionId);
        await recoveryPage.getByRole('alert').filter({ hasText: '채팅방을 불러오지 못했습니다' }).waitFor({ timeout: 15000 });
        assert.equal(requests.slice(readStart).filter(r => r.path === 'rpc/session_message_page').length, 4);
        failMessagePageRequests = 0;
        await recoveryPage.getByRole('button', { name: '다시 불러오기', exact: true }).click();
        await recoveryPage.locator('.chat-scroll').waitFor();
        console.log(JSON.stringify({ roomManualRecovery: true }));
        await recovery.close();
        // The core history must render before slow prompt dependencies. A failed
        // dependency keeps reading and draft entry usable, but never enables send.
        const progressive = await browser.newContext({ viewport:{width:390,height:844}, serviceWorkers:'block' });
        await setup(progressive);
        const progressivePage = await progressive.newPage();
        contextDelay = 2000; contextFailure = false;
        const displayStart = Date.now();
        await progressivePage.goto(origin + '/chat/' + sessionId);
        await progressivePage.locator('.chat-scroll').waitFor();
        const coreDisplayMs = Date.now()-displayStart;
        assert(coreDisplayMs < 1500, 'history must not wait two seconds for prompt settings');
        assert.equal(await progressivePage.getByRole('button',{name:'계속',exact:true}).isEnabled(),false);
        await progressivePage.getByPlaceholder('메시지 입력…').fill('Preserve this draft while loading');
        await progressivePage.getByRole('button',{name:'메시지 전송',exact:true}).waitFor();
        await progressivePage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        assert.equal(await progressivePage.getByPlaceholder('메시지 입력…').inputValue(),'Preserve this draft while loading');
        contextDelay = 0; contextFailure = true;
        await progressivePage.reload();
        await progressivePage.locator('.chat-scroll').waitFor();
        await progressivePage.getByRole('button',{name:'설정 다시 불러오기',exact:true}).waitFor();
        await progressivePage.getByPlaceholder('메시지 입력…').fill('Draft survives context retry');
        assert.equal(await progressivePage.getByRole('button',{name:'메시지 전송',exact:true}).isEnabled(),false);
        const modelsAtContextError = modelRequests;
        await progressivePage.getByPlaceholder('메시지 입력…').press('Enter');
        assert.equal(modelRequests,modelsAtContextError);
        contextFailure = false;
        const coreReadsBeforeRetry = requests.filter(r=>r.path==='rpc/session_message_page').length;
        await progressivePage.getByRole('button',{name:'설정 다시 불러오기',exact:true}).click();
        await progressivePage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        assert.equal(await progressivePage.getByPlaceholder('메시지 입력…').inputValue(),'Draft survives context retry');
        assert.equal(requests.filter(r=>r.path==='rpc/session_message_page').length,coreReadsBeforeRetry,'context retry must not reload history');
        console.log(JSON.stringify({progressiveHistoryMs:coreDisplayMs,promptDelayMs:2000,contextFailurePreservesHistory:true,contextRetryPreservesDraft:true}));
        await progressive.close();
        const creation = await browser.newContext({serviceWorkers:'block'});
        await setup(creation);
        const creationPage = await creation.newPage();
        startDelay = 1500;
        await creationPage.goto(origin+'/works/'+workId);
        await creationPage.getByRole('heading',{name:'Test work',exact:true}).waitFor();
        assert.equal(await creationPage.getByRole('button',{name:'새 채팅 시작',exact:true}).isEnabled(),false);
        await creationPage.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.textContent.trim()==='새 채팅 시작'&&!button.disabled));
        const creationsBefore = createCalls;
        await creationPage.getByRole('button',{name:'새 채팅 시작',exact:true}).evaluate(button=>{button.click();button.click();});
        await creationPage.locator('.chat-scroll').waitFor();
        assert.equal(createCalls-creationsBefore,1,'two synchronous clicks must create exactly one room');
        startDelay = 0; startFailure = true;
        await creationPage.goto(origin+'/works/'+workId);
        await creationPage.getByRole('button',{name:'시작 설정 다시 불러오기',exact:true}).waitFor();
        assert.equal(await creationPage.getByRole('button',{name:'새 채팅 시작',exact:true}).isEnabled(),false);
        startFailure = false;
        await creationPage.getByRole('button',{name:'시작 설정 다시 불러오기',exact:true}).click();
        await creationPage.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.textContent.trim()==='새 채팅 시작'&&!button.disabled));
        console.log(JSON.stringify({startSettingsRequired:true,startFailureRecovery:true,doubleClickCreatesOneRoom:true}));
        await creation.close();
        // Re-enter during a generation: an older initial-page response must not
        // overwrite the completed response that a fresh listener read first.
        const background = await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
        await setup(background);
        const backgroundPage = await background.newPage();
        await backgroundPage.goto(origin+'/chat/'+sessionId);
        await backgroundPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        const modelsBeforeBackground=modelRequests;
        modelDelay=1500;
        await backgroundPage.getByPlaceholder('메시지 입력…').fill('Generation survives route changes');
        await backgroundPage.getByRole('button',{name:'메시지 전송',exact:true}).click();
        const untilModel=Date.now()+10000;
        while(modelRequests===modelsBeforeBackground&&Date.now()<untilModel)await backgroundPage.waitForTimeout(10);
        assert.equal(modelRequests,modelsBeforeBackground+1);
        await backgroundPage.getByRole('link',{name:'작품',exact:true}).first().click();
        nextPageSnapshotDelay=2000;
        await backgroundPage.locator('.desktop-session').first().click();
        await backgroundPage.locator('.chat-scroll').waitFor();
        await backgroundPage.locator('.chat-message').last().getByText(/Generated AI story paragraph/).first().waitFor();
        assert.equal(modelRequests,modelsBeforeBackground+1,'navigation must not restart a paid generation');
        assert.equal(await backgroundPage.locator('.chat-stream').count(),0);
        modelDelay=0;
        console.log(JSON.stringify({backgroundGenerationPreserved:true,lateInitialPageCannotOverwriteCompletion:true}));
        await background.close();
        // First send in a fluid single-work room must use a fresh catalog even
        // while the display's independent theme request is still pending.
        session.theme_override = null;
        session.work_combination_enabled = false;
        themeRows = [{id:'first-send-theme',work_id:workId,owner_id:userId,work_shared:true,name:'First send scene',ai_prompt:'FIRST_SEND_CATALOG_SENTINEL'}, {id:'second-scene',work_id:workId,owner_id:userId,work_shared:true,name:'Second scene',ai_prompt:'Other place'}];
        themeDelay = 1500;
        const promptContext = await browser.newContext({serviceWorkers:'block'});
        await setup(promptContext);
        const promptPage = await promptContext.newPage();
        await promptPage.goto(origin+'/chat/'+sessionId);
        await promptPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        await promptPage.getByPlaceholder('메시지 입력…').fill('Use the first-send scene');
        await promptPage.getByRole('button',{name:'메시지 전송',exact:true}).click();
        await promptPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        assert(JSON.stringify(modelPayloads.at(-1)).includes('FIRST_SEND_CATALOG_SENTINEL'),'first send must include the pending work theme catalog');
        assert(JSON.stringify(modelPayloads.at(-1)).includes('이름: First send scene'),'single-work catalogs must retain unqualified scene names');
        themeDelay = 0;
        const modelsBeforeReroll = modelRequests;
        const writes = () => requests.filter(r=>['POST','PATCH','DELETE'].includes(r.method)).length;
        const writesBeforeReroll = writes();
        generationSummaryTurn = messages.filter(message=>message.role==='user'&&!message.is_hidden).length;
        failRerollSummary = true;
        const summariesBefore = requests.filter(r=>r.path==='summary_versions').length;
        await promptPage.getByRole('button',{name:'다시 생성',exact:true}).click();
        await promptPage.getByRole('dialog',{name:'재생성 지침',exact:true}).getByRole('button',{name:'답변 재생성',exact:true}).click();
        while(requests.filter(r=>r.path==='summary_versions').length===summariesBefore)await promptPage.waitForTimeout(10);
        await promptPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        assert.equal(modelRequests,modelsBeforeReroll,'failed summary reads must not regenerate with missing memory');
        assert.equal(writes(),writesBeforeReroll,'failed reroll context must not write messages');
        failRerollSummary = false; generationSummaryTurn = 0;
        const lastUser = messages.findLast(message=>message.role==='user'&&!message.is_hidden);
        lastUser.command_id='legacy-command'; lastUser.command_name='Legacy'; lastUser.command_prompt=null;
        failRerollCommand = true;
        const commandsBefore = requests.filter(r=>r.path==='commands').length;
        await promptPage.getByRole('button',{name:'다시 생성',exact:true}).click();
        await promptPage.getByRole('dialog',{name:'재생성 지침',exact:true}).getByRole('button',{name:'답변 재생성',exact:true}).click();
        while(requests.filter(r=>r.path==='commands').length===commandsBefore)await promptPage.waitForTimeout(10);
        await promptPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        assert.equal(modelRequests,modelsBeforeReroll,'failed command reads must not regenerate with missing commands');
        assert.equal(writes(),writesBeforeReroll);
        failRerollCommand = false;
        console.log(JSON.stringify({firstSendFreshSingleWorkCatalog:true,rerollSummaryFailurePreservesContext:true,rerollCommandFailurePreservesContext:true}));
        await promptContext.close();
        // Complete output survives both final-save failures and a full reload.
        session.theme_override='builtin';
        const retainedContext = await browser.newContext({serviceWorkers:'block'});
        await setup(retainedContext);
        const retainedPage = await retainedContext.newPage();
        await retainedPage.goto(origin+'/chat/'+sessionId);
        await retainedPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        const modelsBeforeRecovery=modelRequests, rowsBeforeRecovery=messages.length;
        failFinalCommits=2; loseBeginReply=true;
        await retainedPage.getByPlaceholder('메시지 입력…').fill('Keep the answer after both save failures');
        await retainedPage.getByRole('button',{name:'메시지 전송',exact:true}).click();
        await retainedPage.getByRole('alert',{name:'보관한 답변',exact:true}).waitFor();
        assert.equal(modelRequests,modelsBeforeRecovery+1);
        assert.equal(messages.length,rowsBeforeRecovery+2,'lost start reply cannot create duplicate turns');
        assert(messages.at(-1).content==='','failed final save must remain unconfirmed');
        await retainedPage.reload();
        await retainedPage.getByRole('alert',{name:'보관한 답변',exact:true}).waitFor();
        await retainedPage.getByRole('button',{name:'저장 다시 확인',exact:true}).click();
        await retainedPage.getByRole('alert',{name:'보관한 답변',exact:true}).waitFor({state:'hidden'});
        assert.equal(modelRequests,modelsBeforeRecovery+1,'saving a retained answer must never regenerate it');
        assert.equal(messages.at(-1).generation_status,'complete');
        assert(messages.at(-1).content.includes('Generated AI story paragraph'));
        console.log(JSON.stringify({retainedAnswerSurvivesReload:true,boundedFinalSaveRetry:true,lostStartReplyNoDuplicates:true,recoveryModelCalls:0}));
        await retainedContext.close();
        const branching = await browser.newContext({serviceWorkers:'block'});
        await setup(branching);
        const branchPage = await branching.newPage();
        await branchPage.goto(origin+'/chat/'+sessionId);
        await branchPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        failBranchReply=true;
        const beforeBranchRequests=requests.length, modelsBeforeBranch=modelRequests;
        const branchButton = branchPage.locator('.chat-message').last().getByRole('button',{name:'여기서 분기',exact:true});
        const branchDialog = branchPage.getByRole('dialog', { name: '새 시간선 분기', exact: true });
        const branchTitleInput = branchDialog.getByRole('textbox', { name: '새 시간선 이름', exact: true });
        await branchButton.click();
        await branchDialog.getByRole('button', { name: '취소', exact: true }).click();
        assert.equal(branchCalls, 0);
        await branchButton.click();
        assert.equal(await branchTitleInput.getAttribute('type'), 'text', 'a branch name uses a single-line field');
        await branchTitleInput.fill('  새 시간선 제목  ');
        await branchDialog.getByRole('button',{name:'분기',exact:true}).click();
        await branchPage.waitForURL(url=>url.pathname==='/chat/'+branchResult?.id);
        await branchPage.locator('.chat-scroll').waitFor();
        assert.equal(branchCalls,1,'lost branch acknowledgement must recover the saved room without another copy');
        await branchPage.locator('.chat-header').getByText('새 시간선 제목', { exact: true }).waitFor();
        assert.equal(modelRequests,modelsBeforeBranch);
        assert(!requests.slice(beforeBranchRequests).some(r=>['sessions','messages','summary_versions','story_notes'].includes(r.path)&&r.method==='POST'),'branch children must only be copied inside the transaction');
        branchDelay=1500;
        const callsBeforeLeaving=branchCalls;
        await branchButton.click();
        await branchTitleInput.fill('   ');
        await branchDialog.getByRole('button',{name:'분기',exact:true}).click();
        while(branchCalls===callsBeforeLeaving)await branchPage.waitForTimeout(10);
        assert.equal(branchResult.title, '새 시간선 제목 (분기)');
        await branchPage.getByRole('link',{name:'작품',exact:true}).first().click();
        await branchPage.waitForTimeout(1700);
        assert.equal(new URL(branchPage.url()).pathname,'/works','a late branch reply must not pull the user back after navigation');
        branchDelay=0;
        console.log(JSON.stringify({atomicBranchNavigation:true,lostBranchAcknowledgementRecovery:true,clientChildWrites:0}));
        await branching.close();
        // The actual editor keeps changes made after a submitted snapshot.
        const editorContext = await browser.newContext({serviceWorkers:'block'});
        await setup(editorContext);
        const editorV2 = process.argv.includes('--editor-v2');
        if (editorV2) await editorContext.addInitScript(()=>localStorage.setItem('inuchat.interface-design.v1','v2'));
        let editorPermission = false;
        await editorContext.route('https://loading-check.test/rest/v1/rpc/can_edit_work', async route => {
            assert.equal(route.request().postDataJSON().target_work_id, workId);
            await route.fulfill({ json: editorPermission });
        });
        let releaseEditorSave, editorSaveBody;
        await editorContext.route(editorV2 ? 'https://loading-check.test/rest/v1/rpc/save_work_editor_v2' : 'https://loading-check.test/rest/v1/rpc/save_work_editor_parts',async route=>{
            editorSaveBody=route.request().postDataJSON();
            await new Promise(resolve=>releaseEditorSave=resolve);
            await route.fulfill({status:200,contentType:'application/json',body:'true'});
        });
        const editorPage = await editorContext.newPage();
        await editorPage.goto(origin+'/create/'+workId);
        await editorPage.getByText('작품을 수정할 권한이 없습니다.', { exact: true }).waitFor();
        assert.equal(await editorPage.locator('.work-editor').count(), 0);
        editorPermission = true;
        await editorPage.reload();
        const titleInput=editorPage.locator('.editor-basic input:not([type="file"])').first();
        await titleInput.waitFor();
        await titleInput.fill('Submitted title');
        if (editorV2) await editorPage.getByLabel(/상세 소개/).fill('## 상세 설명');
        await editorPage.locator('.work-editor-header button').last().click();
        const editorDeadline=Date.now()+10000;
        while(!releaseEditorSave&&Date.now()<editorDeadline)await editorPage.waitForTimeout(10);
        assert(releaseEditorSave,'editor must use the atomic save RPC');
        await titleInput.fill('Newer unsaved title');
        releaseEditorSave();
        await editorPage.waitForFunction(()=>!document.querySelector('.work-editor-header button:last-child').disabled);
        assert.equal(await titleInput.inputValue(),'Newer unsaved title');
        if (editorV2) assert.equal(editorSaveBody.desired.detailed_description,'## 상세 설명');
        assert.equal(editorSaveBody.desired.work.title,'Submitted title');
        assert((await editorPage.locator('.work-editor-header button').last().textContent()).includes('저장'));
        assert((await editorPage.evaluate(id=>localStorage.getItem('inuchat:work-editor-draft:'+id),workId)).includes('Newer unsaved title'));
        console.log(JSON.stringify({editorAtomicSave:true,newerEditorInputAndDraftPreserved:true}));
        await editorContext.close();
        await verifyCodeNoiseRendering();
        await verifyFluidSceneReading();
        await verifySceneLayoutDuringSend();
        await verifyLegacyBrowserTurns();

        // A failed settings read cannot offer an empty global-prompt save.
        const adminContext = await browser.newContext({serviceWorkers:'block'});
        await setup(adminContext);
        await adminContext.route('https://loading-check.test/rest/v1/rpc/is_settings_admin', route => route.fulfill({ json: true }));
        let noiseTextSettings = { frames_per_second: 18, max_length: 20 };
        await adminContext.route('https://loading-check.test/rest/v1/noise_text_settings*', route => {
            if (route.request().method() === 'PATCH') noiseTextSettings = { ...noiseTextSettings, ...route.request().postDataJSON() };
            return route.fulfill({ json: noiseTextSettings });
        });
        let adminLoadFailed=true, adminSaves=0, adminSaveBody;
        const adminConfig={system_prompt:'ORIGINAL GLOBAL',theme_prompt:'ORIGINAL THEME',multichat_system_prompt:'ORIGINAL MULTI',work_combination_prompt:'',summary_prompt:'ORIGINAL SUMMARY',semi_multichat_prompt:'ORIGINAL SEMI',semi_sync_summary_prompt:'ORIGINAL SYNC',persona_death_prompt:'',persona_living_archive_prompt:'',persona_transition_notice_template:'',knowledge_config:{}};
        await adminContext.route('https://loading-check.test/rest/v1/platform_config*',route=>route.fulfill({status:adminLoadFailed?503:200,contentType:'application/json',body:JSON.stringify(adminLoadFailed?{message:'configuration unavailable'}:adminConfig)}));
        await adminContext.route('https://loading-check.test/rest/v1/rpc/save_admin_settings_with_persona_transition',route=>{
            adminSaves++;adminSaveBody=route.request().postDataJSON();
            assert(route.request().url().length<200,'long prompts must not be put in URL filters');
            return route.fulfill({status:200,contentType:'application/json',body:'true'});
        });
        const adminPage=await adminContext.newPage();
        await adminPage.goto(origin+'/settings');
        await adminPage.getByRole('button',{name:'운영자',exact:true}).click();
        const noiseRateInput = adminPage.getByRole('spinbutton', { name: '초당 갱신 횟수', exact: true });
        const noiseLengthInput = adminPage.getByRole('spinbutton', { name: '최대 글자 수', exact: true });
        const noiseRateSave = adminPage.getByRole('button', { name: '노이즈 텍스트 설정 저장', exact: true });
        await noiseRateInput.fill('61');
        assert.ok(await noiseRateSave.isDisabled());
        await noiseRateInput.fill('25');
        await noiseLengthInput.fill('101');
        assert.ok(await noiseRateSave.isDisabled());
        await noiseLengthInput.fill('32');
        await noiseRateSave.click();
        await adminPage.getByText('노이즈 텍스트 설정을 저장했습니다.', { exact: true }).waitFor();
        assert.deepEqual(noiseTextSettings, { frames_per_second: 25, max_length: 32 });
        await adminPage.getByRole('button', { name: '색 추가', exact: true }).click();
        await adminPage.getByLabel('프리셋 4 이름').fill('바다');
        await adminPage.getByLabel('프리셋 4 색').fill('#1144aa');
        await adminPage.getByLabel('프리셋 1 사용').uncheck();
        await adminPage.getByRole('button', { name: '색 프리셋 저장', exact: true }).click();
        await adminPage.getByText('색 프리셋을 저장했습니다.', { exact: true }).waitFor();
        assert(timelinePresets.some(preset => preset.label === '바다' && preset.hex === '#1144aa'));
        assert.equal(timelinePresets[0].enabled, false);
        await adminPage.getByText('configuration unavailable 입력은 유지했습니다. 다시 불러와 주세요.',{exact:true}).waitFor();
        assert.equal(await adminPage.locator('#shared-scene-theme').inputValue(), 'dark');
        assert.equal(await adminPage.getByLabel('전역 시스템 프롬프트',{exact:true}).isDisabled(),true);
        assert.equal(await adminPage.getByRole('button',{name:'전체 설정 저장',exact:true}).isDisabled(),true);
        assert.equal(adminSaves,0);
        adminLoadFailed=false;
        await adminPage.locator('[data-settings-section="admin"]').getByRole('button',{name:'다시 불러오기',exact:true}).click();
        await adminPage.getByLabel('전역 시스템 프롬프트',{exact:true}).fill('LONG PROMPT '.repeat(1000));
        await adminPage.getByRole('button',{name:'전체 설정 저장',exact:true}).click();
        await adminPage.getByText('전체 관리자 설정을 저장했습니다. 다음 요청부터 적용됩니다.',{exact:true}).waitFor();
        assert.equal(adminSaves,1);assert.equal(adminSaveBody.previous.system_prompt,'ORIGINAL GLOBAL');
        assert.equal(adminSaveBody.desired.theme_prompt,'ORIGINAL THEME');assert.equal(adminSaveBody.desired.multichat_system_prompt,'ORIGINAL MULTI');
        console.log(JSON.stringify({failedAdminReadCannotErasePrompts:true,longPromptBodySave:true,otherPromptsPreserved:true}));
        await adminContext.close();

        // Changing a variant in the same tab increments versions on the server.
        // Verify the new version is used immediately, without reopening the room.
        const selectionContext=await browser.newContext({serviceWorkers:'block'});
        await setup(selectionContext);
        const selectionPage=await selectionContext.newPage();
        selectionPage.on('pageerror',e=>errors.push(e.message));
        const snapshot=structuredClone(messages);
        const previous=messages.findLast(m=>m.role==='assistant'&&m.is_active_variant);
        const groupId=previous.reroll_group_id??previous.id;
        const variant={...previous,id:'same-window-variant',reroll_group_id:groupId,reroll_index:(previous.reroll_index??1)+1,
            content:'Second version for same-window editing',is_active_variant:false,content_version:0};
        messages.push(variant);
        await selectionPage.goto(origin+'/chat/'+sessionId);
        await selectionPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        await selectionPage.getByLabel('리롤 답변 선택').last().selectOption(variant.id);
        const selected=selectionPage.locator('[data-scroll-anchor="'+variant.id+'"]');
        await selected.getByText(variant.content,{exact:true}).waitFor();
        await selected.getByRole('button',{name:'메시지 편집',exact:true}).click();
        await selected.locator('textarea').fill('Edited immediately after selecting');
        const selectionEditStart=requests.length;
        await selected.getByRole('button',{name:'저장',exact:true}).click();
        await selected.locator('textarea').waitFor({state:'hidden'});
        assert.equal(messages.find(m=>m.id===variant.id).content,'Edited immediately after selecting');
        assert.equal(requests.slice(selectionEditStart).filter(r=>r.path==='rpc/mutate_session_message').length,1,'latest server version must be reflected without a conflict/retry');
        await selected.getByRole('button',{name:'메시지 편집',exact:true}).click();
        messages=messages.map(m=>m.id===variant.id?{...m,content:'Actual external change',content_version:m.content_version+1}:m);
        await selected.locator('textarea').fill('Keep my unsaved edit');
        await selected.getByRole('button',{name:'저장',exact:true}).click();
        await selectionPage.getByText(/저장된 메시지가 변경되었습니다/).first().waitFor();
        assert.equal(await selected.locator('textarea').inputValue(),'Keep my unsaved edit');
        assert.equal(messages.find(m=>m.id===variant.id).content,'Actual external change','a real conflict is not overwritten');
        console.log(JSON.stringify({sameWindowSelectionEdit:true,latestServerVersionUsed:true,realConflictDraftPreserved:true}));
        await selectionContext.close();messages=snapshot;

        // Hold the dialogue request open. Theme preparation must still start,
        // but the model cannot be called until the dialogue is released.
        const parallelContext=await browser.newContext({serviceWorkers:'block'});
        await setup(parallelContext);
        const parallelPage=await parallelContext.newPage();
        const previousTheme=session.theme_override;session.theme_override=null;
        await parallelPage.goto(origin+'/chat/'+sessionId);
        await parallelPage.waitForFunction(()=>!!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]')&&!document.querySelector('button[aria-label="메시지 전송"],button[aria-label="계속"]').disabled);
        await parallelPage.waitForTimeout(200);
        const parallelStart=requests.length, modelsBeforeParallel=modelRequests;
        holdGenerationContext=true;releaseGenerationContext=undefined;
        try {
            await parallelPage.getByPlaceholder('메시지 입력…').fill('Parallel preparation fixture');
            await parallelPage.getByRole('button',{name:'메시지 전송',exact:true}).click();
            await parallelPage.locator('.chat-stream').getByText('대화 준비 중…', { exact: true }).waitFor();
            const until=Date.now()+3000;
            while((!releaseGenerationContext||!requests.slice(parallelStart).some(r=>r.path==='themes'))&&Date.now()<until)await parallelPage.waitForTimeout(10);
            assert(releaseGenerationContext,'dialogue request was held');
            assert(requests.slice(parallelStart).some(r=>r.path==='themes'),'fresh themes must load while dialogue is still pending');
            assert.equal(modelRequests,modelsBeforeParallel,'no model call before all prompt data is ready');
        } finally { holdGenerationContext=false;releaseGenerationContext?.(); }
        await parallelPage.waitForFunction(()=>!document.querySelector('.chat-stream'));
        assert.equal(modelRequests,modelsBeforeParallel+1);
        const traces=await parallelPage.evaluate(()=>JSON.parse(sessionStorage.getItem('inuchat.timings.v1')??'[]'));
        const trace=traces.findLast(t=>t.operation==='send');
        assert(trace&&trace.stages['model-request']!==undefined&&trace.stages['first-content']!==undefined&&trace.stages.save!==undefined);
        assert(!JSON.stringify(traces).includes('Parallel preparation fixture'),'timings cannot contain message text');
        console.log(JSON.stringify({parallelThemePreparation:true,noPrematureModelCall:true,firstEventAndContentTimings:true}));
        session.theme_override=previousTheme;
        await parallelContext.close();

    }
}
finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    await rm(base, { recursive: true, force: true });
}
