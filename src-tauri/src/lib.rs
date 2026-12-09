use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use tauri::{
    Emitter, Manager,
    menu::{
        AboutMetadata, CheckMenuItem, Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu,
    },
};

pub mod document;
mod export;
pub mod external_watch;
pub mod ipc;
pub mod session_restore;

use ipc::DocumentStore;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthStatus {
    service: &'static str,
    version: &'static str,
}

#[derive(Default)]
struct ExitGuard {
    programmatic_exit_requested: AtomicBool,
}

const APP_QUIT_MENU_ID: &str = "textora-app-quit";
const APP_EXIT_REQUESTED_EVENT: &str = "textora-app-exit-requested";
const MAIN_WINDOW_LABEL: &str = "main";
const FILE_MENU_ID: &str = "textora-file";
const EDIT_MENU_ID: &str = "textora-edit";
const APP_FILL_COLUMN_SEQUENCE_MENU_ID: &str = "textora-fill-column-sequence";
const APP_FORMAT_CODE_BLOCK_MENU_ID: &str = "textora-format-code-block";
const APP_OPEN_MENU_ID: &str = "textora-open";
const APP_SAVE_MENU_ID: &str = "textora-save";
const APP_SAVE_AS_MENU_ID: &str = "textora-save-as";
const APP_OPEN_CONTAINING_FOLDER_MENU_ID: &str = "textora-open-containing-folder";
const APP_EXPORT_SUBMENU_ID: &str = "textora-export";
const APP_EXPORT_PDF_MENU_ID: &str = "textora-export-pdf";
const APP_EXPORT_DOCX_MENU_ID: &str = "textora-export-docx";
const EDITOR_MENU_COMMAND_EVENT: &str = "textora-editor-menu-command";
const APP_PREVIEW_MENU_ID: &str = "textora-preview";
const APP_WYSIWYG_MENU_ID: &str = "textora-wysiwyg";
/// 参与前端投影的原生菜单项及其固定命令。
const EDITOR_MENU_COMMANDS: [(&str, &str); 10] = [
    (APP_OPEN_MENU_ID, "open"),
    (APP_SAVE_MENU_ID, "save"),
    (APP_SAVE_AS_MENU_ID, "save-as"),
    (APP_OPEN_CONTAINING_FOLDER_MENU_ID, "open-containing-folder"),
    (APP_EXPORT_PDF_MENU_ID, "export-pdf"),
    (APP_EXPORT_DOCX_MENU_ID, "export-docx"),
    (APP_PREVIEW_MENU_ID, "preview"),
    (APP_WYSIWYG_MENU_ID, "wysiwyg"),
    (APP_FILL_COLUMN_SEQUENCE_MENU_ID, "fill-column-sequence"),
    (APP_FORMAT_CODE_BLOCK_MENU_ID, "format-code-block"),
];
const APP_WORD_WRAP_MENU_ID: &str = "textora-word-wrap";
const WORD_WRAP_CHANGED_EVENT: &str = "textora-word-wrap-changed";
const APP_COLUMN_RULER_MENU_ID: &str = "textora-column-ruler";
const COLUMN_RULER_CHANGED_EVENT: &str = "textora-column-ruler-changed";
const APP_SYNTAX_SUBMENU_ID: &str = "textora-syntax";
const APP_SYNTAX_MENU_PREFIX: &str = "textora-syntax-";
const SYNTAX_MODE_CHANGED_EVENT: &str = "textora-syntax-mode-changed";

/// 原生 `View > Syntax` 的固定模式清单（`LanguageMode`、菜单文案），顺序即子菜单顺序。
/// 菜单项 id 为 `textora-syntax-{mode}`；事件只回传表内明确的 `mode` 字符串。
const SYNTAX_MODES: &[(&str, &str)] = &[
    ("plain-text", "Plain Text"),
    ("javascript", "JavaScript"),
    ("typescript", "TypeScript"),
    ("json", "JSON"),
    ("html", "HTML"),
    ("css", "CSS"),
    ("rust", "Rust"),
    ("python", "Python"),
    ("java", "Java"),
    ("shell", "Shell"),
    ("sql", "SQL"),
    ("toml", "TOML"),
    ("yaml", "YAML"),
    ("markdown", "Markdown"),
    ("mermaid", "Mermaid"),
];

/// 原生 `View > Syntax` 选择事件载荷：携带固定清单内的明确 `LanguageMode`，前端只在
/// 活动标签未保存且模式受支持时采用。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SyntaxModeChanged {
    mode: String,
}

/// `mode` 是否为固定清单内的受支持模式。
fn syntax_mode_is_supported(mode: &str) -> bool {
    SYNTAX_MODES.iter().any(|(known, _)| *known == mode)
}

/// 重建 `View > Syntax` 模式项被点击前的勾选状态。macOS 点击 check item 时已先切换
/// 自身勾选，事件处理入口读到的是点击后的值：点击前勾选 = 被点击项取反、其余项保持
/// 入口值。`entry_checked` 与 `clicked_index` 分别为入口勾选向量与被点击项下标。
fn syntax_pre_click_checked(entry_checked: &[bool], clicked_index: usize) -> Vec<bool> {
    entry_checked
        .iter()
        .enumerate()
        .map(|(index, checked)| {
            if index == clicked_index {
                !checked
            } else {
                *checked
            }
        })
        .collect()
}

/// 按 View 子菜单中的固定 id 取出查看选项。
fn view_toggle_menu_item(
    app_handle: &tauri::AppHandle,
    id: &str,
) -> Option<CheckMenuItem<tauri::Wry>> {
    let menu = app_handle.menu()?;
    let view_submenu = menu.items().ok()?.into_iter().find_map(|kind| match kind {
        MenuItemKind::Submenu(sub) if sub.text().ok().as_deref() == Some("View") => Some(sub),
        _ => None,
    })?;
    match view_submenu.get(id)? {
        MenuItemKind::Check(item) => Some(item),
        _ => None,
    }
}

/// 取出 `View > Syntax` 子菜单内的全部模式 check item，顺序与 {@link SYNTAX_MODES} 一致。
fn syntax_menu_items(app_handle: &tauri::AppHandle) -> Option<Vec<CheckMenuItem<tauri::Wry>>> {
    let menu = app_handle.menu()?;
    let view_submenu = menu.items().ok()?.into_iter().find_map(|kind| match kind {
        MenuItemKind::Submenu(sub) if sub.text().ok().as_deref() == Some("View") => Some(sub),
        _ => None,
    })?;
    let syntax_submenu = match view_submenu.get(APP_SYNTAX_SUBMENU_ID)? {
        MenuItemKind::Submenu(sub) => sub,
        _ => return None,
    };
    let mut items = Vec::with_capacity(SYNTAX_MODES.len());
    for (mode, _) in SYNTAX_MODES {
        let menu_id = format!("{APP_SYNTAX_MENU_PREFIX}{mode}");
        match syntax_submenu.get(menu_id.as_str())? {
            MenuItemKind::Check(item) => items.push(item),
            _ => return None,
        }
    }
    Some(items)
}

/// 原生 View 查看选项事件使用点击后的勾选值。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ViewToggleChanged {
    enabled: bool,
}

#[derive(Default)]
struct EditorMenuRevision {
    revision: AtomicU64,
    window_generation: AtomicU64,
    /// 最后成功应用的投影中两个 View 模式勾选项的勾选值。
    preview_checked: AtomicBool,
    wysiwyg_checked: AtomicBool,
}

impl EditorMenuRevision {
    /// 以当前已发布版本发出命令；版本 0（未武装或主窗口已销毁）时不出命令。
    fn command(&self, command: &'static str) -> Option<EditorMenuCommand> {
        let revision = self.revision.load(Ordering::Relaxed);
        (revision != 0).then_some(EditorMenuCommand { command, revision })
    }

    /// View 模式勾选命令对应的可信勾选值；非勾选命令返回 `None`。
    fn view_mode_checked(&self, command: &str) -> Option<bool> {
        match command {
            "preview" => Some(self.preview_checked.load(Ordering::Relaxed)),
            "wysiwyg" => Some(self.wysiwyg_checked.load(Ordering::Relaxed)),
            _ => None,
        }
    }

    fn should_apply(&self, revision: u64) -> bool {
        revision > self.revision.load(Ordering::Relaxed)
    }

    fn publish(&self, revision: u64) {
        self.revision.store(revision, Ordering::Relaxed);
    }

    fn reset(&self) {
        self.window_generation.fetch_add(1, Ordering::Relaxed);
        self.publish(0);
        self.preview_checked.store(false, Ordering::Relaxed);
        self.wysiwyg_checked.store(false, Ordering::Relaxed);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
struct EditorMenuCommand {
    command: &'static str,
    revision: u64,
}

/// `View > Preview` / `View > WYSIWYG` 的投影：每项独立启用，不可用时不勾选。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EditorViewMode {
    preview_available: bool,
    wysiwyg_available: bool,
    preview_checked: bool,
    wysiwyg_checked: bool,
}

/// 前端同步的可用性、View 模式勾选与版本，作为一个投影应用。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct EditorMenuProjection {
    revision: u64,
    open: bool,
    save: bool,
    save_as: bool,
    open_containing_folder: bool,
    /// `File > Export` 两个格式共用的可用性；事件只携带各自的固定命令。
    export: bool,
    fill_column_sequence: bool,
    format_code_block: bool,
    view_mode: EditorViewMode,
}

/// 应用一个投影：不新于已发布版本的忽略；菜单项更新成功后才记录勾选并发布版本，使
/// `on_menu_event` 读到的版本、可用性与可信勾选始终属于同一投影。`apply` 只承担菜单项
/// 副作用。
fn apply_editor_menu_projection(
    revision: &EditorMenuRevision,
    window_generation: u64,
    mut projection: EditorMenuProjection,
    apply: impl FnOnce(EditorMenuProjection) -> Result<(), String>,
) -> Result<(), String> {
    if window_generation != revision.window_generation.load(Ordering::Relaxed)
        || !revision.should_apply(projection.revision)
    {
        return Ok(());
    }
    projection.view_mode.preview_checked &= projection.view_mode.preview_available;
    projection.view_mode.wysiwyg_checked &= projection.view_mode.wysiwyg_available;
    apply(projection)?;
    revision
        .preview_checked
        .store(projection.view_mode.preview_checked, Ordering::Relaxed);
    revision
        .wysiwyg_checked
        .store(projection.view_mode.wysiwyg_checked, Ordering::Relaxed);
    revision.publish(projection.revision);
    Ok(())
}

fn set_editor_menu_enabled(
    app: &tauri::AppHandle,
    projection: EditorMenuProjection,
) -> Result<(), String> {
    let open = standard_editor_menu_item(app, FILE_MENU_ID, APP_OPEN_MENU_ID)
        .ok_or("Open menu item is unavailable")?;
    let save = standard_editor_menu_item(app, FILE_MENU_ID, APP_SAVE_MENU_ID)
        .ok_or("Save menu item is unavailable")?;
    let save_as = standard_editor_menu_item(app, FILE_MENU_ID, APP_SAVE_AS_MENU_ID)
        .ok_or("Save As menu item is unavailable")?;
    let open_containing_folder =
        standard_editor_menu_item(app, FILE_MENU_ID, APP_OPEN_CONTAINING_FOLDER_MENU_ID)
            .ok_or("Open Containing Folder menu item is unavailable")?;
    let export_pdf = export_menu_item(app, APP_EXPORT_PDF_MENU_ID)
        .ok_or("Export PDF menu item is unavailable")?;
    let export_docx = export_menu_item(app, APP_EXPORT_DOCX_MENU_ID)
        .ok_or("Export Word menu item is unavailable")?;
    let fill_column_sequence =
        standard_editor_menu_item(app, EDIT_MENU_ID, APP_FILL_COLUMN_SEQUENCE_MENU_ID)
            .ok_or("Fill Column Sequence menu item is unavailable")?;
    let format_code_block =
        standard_editor_menu_item(app, EDIT_MENU_ID, APP_FORMAT_CODE_BLOCK_MENU_ID)
            .ok_or("Format Code Block menu item is unavailable")?;
    let preview = view_toggle_menu_item(app, APP_PREVIEW_MENU_ID)
        .ok_or("Preview menu item is unavailable")?;
    let wysiwyg = view_toggle_menu_item(app, APP_WYSIWYG_MENU_ID)
        .ok_or("WYSIWYG menu item is unavailable")?;
    open.set_enabled(projection.open)
        .map_err(|error| error.to_string())?;
    save.set_enabled(projection.save)
        .map_err(|error| error.to_string())?;
    save_as
        .set_enabled(projection.save_as)
        .map_err(|error| error.to_string())?;
    open_containing_folder
        .set_enabled(projection.open_containing_folder)
        .map_err(|error| error.to_string())?;
    export_pdf
        .set_enabled(projection.export)
        .map_err(|error| error.to_string())?;
    export_docx
        .set_enabled(projection.export)
        .map_err(|error| error.to_string())?;
    fill_column_sequence
        .set_enabled(projection.fill_column_sequence)
        .map_err(|error| error.to_string())?;
    format_code_block
        .set_enabled(projection.format_code_block)
        .map_err(|error| error.to_string())?;
    preview
        .set_checked(projection.view_mode.preview_checked)
        .map_err(|error| error.to_string())?;
    wysiwyg
        .set_checked(projection.view_mode.wysiwyg_checked)
        .map_err(|error| error.to_string())?;
    preview
        .set_enabled(projection.view_mode.preview_available)
        .map_err(|error| error.to_string())?;
    wysiwyg
        .set_enabled(projection.view_mode.wysiwyg_available)
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// 按固定 id 取出 File、Edit 的普通项或 View 的勾选项。
fn editor_menu_item(app: &tauri::AppHandle, id: &str) -> Option<MenuItemKind<tauri::Wry>> {
    if matches!(
        id,
        APP_FILL_COLUMN_SEQUENCE_MENU_ID | APP_FORMAT_CODE_BLOCK_MENU_ID
    ) {
        return standard_editor_menu_item(app, EDIT_MENU_ID, id).map(MenuItemKind::MenuItem);
    }
    if matches!(id, APP_EXPORT_PDF_MENU_ID | APP_EXPORT_DOCX_MENU_ID) {
        return export_menu_item(app, id).map(MenuItemKind::MenuItem);
    }
    standard_editor_menu_item(app, FILE_MENU_ID, id)
        .map(MenuItemKind::MenuItem)
        .or_else(|| view_toggle_menu_item(app, id).map(MenuItemKind::Check))
}

/// `File > Export` 子菜单内的普通项；Export 是 File 下按固定 id 定位的嵌套子菜单。
fn export_menu_item(app: &tauri::AppHandle, id: &str) -> Option<MenuItem<tauri::Wry>> {
    let MenuItemKind::Submenu(file) = app.menu()?.get(FILE_MENU_ID)? else {
        return None;
    };
    let MenuItemKind::Submenu(export) = file.get(APP_EXPORT_SUBMENU_ID)? else {
        return None;
    };
    match export.get(id)? {
        MenuItemKind::MenuItem(item) => Some(item),
        _ => None,
    }
}

fn standard_editor_menu_item(
    app: &tauri::AppHandle,
    submenu_id: &str,
    id: &str,
) -> Option<MenuItem<tauri::Wry>> {
    let MenuItemKind::Submenu(submenu) = app.menu()?.get(submenu_id)? else {
        return None;
    };
    match submenu.get(id)? {
        MenuItemKind::MenuItem(item) => Some(item),
        _ => None,
    }
}

/// 原生菜单点击由事件循环异步送达 `on_menu_event`，而同步 IPC 命令在主线程直接运行：
/// 投影若在此写入版本，先入队、后送达的点击会带上新版本并作用于新标签。投影只能作为
/// 主线程任务排入与点击相同的 tao 事件队列，按入队顺序在点击之后应用。
/// `run_on_main_thread` 在主线程会立即执行而非入队，因此先转到工作线程再投递。
#[tauri::command]
fn sync_editor_menu(
    app: tauri::AppHandle,
    revision: u64,
    open_available: bool,
    save_available: bool,
    save_as_available: bool,
    open_containing_folder_available: bool,
    export_available: bool,
    fill_column_sequence_available: bool,
    format_code_block_available: bool,
    view_mode: EditorViewMode,
) {
    let projection = EditorMenuProjection {
        revision,
        open: open_available,
        save: save_available,
        save_as: save_as_available,
        open_containing_folder: open_containing_folder_available,
        export: export_available,
        fill_column_sequence: fill_column_sequence_available,
        format_code_block: format_code_block_available,
        view_mode,
    };
    let generation = app
        .state::<EditorMenuRevision>()
        .window_generation
        .load(Ordering::Relaxed);
    let dispatcher = app.clone();
    queue_editor_menu_update(
        move |update| dispatcher.run_on_main_thread(update),
        move || {
            if app.get_webview_window(MAIN_WINDOW_LABEL).is_none() {
                return;
            }
            if let Err(error) = apply_editor_menu_projection(
                &app.state::<EditorMenuRevision>(),
                generation,
                projection,
                |projection| set_editor_menu_enabled(&app, projection),
            ) {
                eprintln!("Failed to update editor menu: {error}");
            }
        },
    );
}

fn queue_editor_menu_update<E: std::fmt::Display>(
    dispatch: impl FnOnce(Box<dyn FnOnce() + Send>) -> Result<(), E> + Send + 'static,
    update: impl FnOnce() + Send + 'static,
) {
    tauri::async_runtime::spawn(async move {
        if let Err(error) = dispatch(Box::new(update)) {
            eprintln!("Failed to queue editor menu update: {error}");
        }
    });
}

#[tauri::command]
fn health_check() -> HealthStatus {
    HealthStatus {
        service: "document-core",
        version: env!("CARGO_PKG_VERSION"),
    }
}

/// 前端在完成未保存关闭确认后请求正常退出。`AppHandle::exit` 触发
/// `RunEvent::ExitRequested`；该路径通过 Rust 侧一次性标记放行，不被用户退出保护再次拦截。
#[tauri::command]
fn request_app_exit(app: tauri::AppHandle, guard: tauri::State<'_, ExitGuard>) {
    guard
        .programmatic_exit_requested
        .store(true, Ordering::SeqCst);
    app.exit(0);
}

/// 前端在注册 `textora-word-wrap-changed` 监听并同步偏好后调用：把菜单勾选设置为当前
/// 偏好并启用菜单。只接受布尔值，不回写前端偏好、不产生菜单事件；失败时菜单保持禁用，
/// 下次应用启动重新尝试。
#[tauri::command]
fn initialize_word_wrap_menu(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    initialize_view_toggle(&app, APP_WORD_WRAP_MENU_ID, enabled)
}

#[tauri::command]
fn initialize_column_ruler_menu(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    initialize_view_toggle(&app, APP_COLUMN_RULER_MENU_ID, enabled)
}

fn initialize_view_toggle(app: &tauri::AppHandle, id: &str, enabled: bool) -> Result<(), String> {
    let item =
        view_toggle_menu_item(app, id).ok_or_else(|| format!("Menu item {id} is unavailable"))?;
    item.set_checked(enabled)
        .map_err(|error| error.to_string())?;
    item.set_enabled(true).map_err(|error| error.to_string())?;
    Ok(())
}

/// 前端在注册 `textora-syntax-mode-changed` 监听并武装同步后按活动标签状态调用：活动
/// 标签可操作时启用全部模式项并唯一勾选 `checked_mode`，否则禁用并清除全部勾选。
/// `checked_mode` 仅接受固定清单内的模式（可用时必填），不建立任意字符串到能力的通道；
/// 不回写前端状态、不产生菜单事件。失败时菜单保持现状，前端继续按标签状态工作。
#[tauri::command]
fn update_syntax_menu(
    app: tauri::AppHandle,
    available: bool,
    checked_mode: Option<String>,
) -> Result<(), String> {
    let checked_mode = if available {
        Some(
            checked_mode
                .as_deref()
                .filter(|mode| syntax_mode_is_supported(mode))
                .ok_or_else(|| "Unsupported syntax mode".to_owned())?,
        )
    } else {
        None
    };
    let items =
        syntax_menu_items(&app).ok_or_else(|| "Syntax menu items are unavailable".to_owned())?;
    for (index, item) in items.iter().enumerate() {
        let is_checked = checked_mode == Some(SYNTAX_MODES[index].0);
        item.set_checked(is_checked)
            .map_err(|error| error.to_string())?;
        item.set_enabled(available)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// 用户发起的退出一律先拦截并交给前端判断，避免依赖前端异步同步的保护状态在时序窗口内
/// 被绕过；只有 `request_app_exit` 设置的一次性 Rust 标记才直接放行。
fn should_guard_user_exit(guard: &ExitGuard) -> bool {
    !guard
        .programmatic_exit_requested
        .swap(false, Ordering::SeqCst)
}

fn emit_app_exit_requested(app_handle: &tauri::AppHandle) {
    let _ = app_handle.emit(APP_EXIT_REQUESTED_EVENT, ());
}

#[cfg(target_os = "macos")]
fn show_main_window(app_handle: &tauri::AppHandle) {
    if let Some(window) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }

    if let Some(window_config) = app_handle
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW_LABEL)
    {
        if let Ok(window) = tauri::WebviewWindowBuilder::from_config(app_handle, window_config)
            .and_then(|builder| builder.build())
        {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}

#[cfg(target_os = "macos")]
fn schedule_show_main_window(app_handle: &tauri::AppHandle) {
    let app_handle = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        let show_handle = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || show_main_window(&show_handle));
    });
}

#[cfg(target_os = "macos")]
fn build_app_menu(app_handle: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let pkg_info = app_handle.package_info();
    let config = app_handle.config();
    let about_metadata = AboutMetadata {
        name: Some(pkg_info.name.clone()),
        version: Some(pkg_info.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config
            .bundle
            .publisher
            .clone()
            .map(|publisher| vec![publisher]),
        ..Default::default()
    };
    let quit_text = format!("Quit {}", pkg_info.name);
    let quit_item = MenuItem::with_id(
        app_handle,
        APP_QUIT_MENU_ID,
        quit_text,
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    let open_item = MenuItem::with_id(
        app_handle,
        APP_OPEN_MENU_ID,
        "Open…",
        false,
        Some("CmdOrCtrl+O"),
    )?;
    let save_item = MenuItem::with_id(
        app_handle,
        APP_SAVE_MENU_ID,
        "Save",
        false,
        Some("CmdOrCtrl+S"),
    )?;
    let save_as_item = MenuItem::with_id(
        app_handle,
        APP_SAVE_AS_MENU_ID,
        "Save As…",
        false,
        Some("CmdOrCtrl+Shift+S"),
    )?;
    let open_containing_folder_item = MenuItem::with_id(
        app_handle,
        APP_OPEN_CONTAINING_FOLDER_MENU_ID,
        "Open Containing Folder",
        false,
        None::<&str>,
    )?;
    // File > Export：初始禁用的嵌套子菜单，两个格式共用前端投影的可用性。
    let export_pdf_item = MenuItem::with_id(
        app_handle,
        APP_EXPORT_PDF_MENU_ID,
        "PDF (.pdf)…",
        false,
        None::<&str>,
    )?;
    let export_docx_item = MenuItem::with_id(
        app_handle,
        APP_EXPORT_DOCX_MENU_ID,
        "Word (.docx)…",
        false,
        None::<&str>,
    )?;
    let export_submenu = Submenu::with_id_and_items(
        app_handle,
        APP_EXPORT_SUBMENU_ID,
        "Export",
        true,
        &[&export_pdf_item, &export_docx_item],
    )?;
    // 门禁：默认勾选但禁用，前端完成事件监听注册与偏好同步后经受限命令启用。
    let word_wrap_item = CheckMenuItem::with_id(
        app_handle,
        APP_WORD_WRAP_MENU_ID,
        "Word Wrap",
        false,
        true,
        None::<&str>,
    )?;
    let column_ruler_item = CheckMenuItem::with_id(
        app_handle,
        APP_COLUMN_RULER_MENU_ID,
        "Show Column Ruler",
        false,
        true,
        None::<&str>,
    )?;
    // View > Preview / WYSIWYG：初始禁用且不勾选；勾选只跟随前端投影，不随 AppKit 点击
    // 切换（on_menu_event 会先恢复为最后成功应用的投影）。
    let fill_column_sequence_item = MenuItem::with_id(
        app_handle,
        APP_FILL_COLUMN_SEQUENCE_MENU_ID,
        "Fill Column Sequence",
        false,
        Some("CmdOrCtrl+Alt+N"),
    )?;
    let format_code_block_item = MenuItem::with_id(
        app_handle,
        APP_FORMAT_CODE_BLOCK_MENU_ID,
        "Format Code Block",
        false,
        None::<&str>,
    )?;
    let preview_item = CheckMenuItem::with_id(
        app_handle,
        APP_PREVIEW_MENU_ID,
        "Preview",
        false,
        false,
        None::<&str>,
    )?;
    let wysiwyg_item = CheckMenuItem::with_id(
        app_handle,
        APP_WYSIWYG_MENU_ID,
        "WYSIWYG",
        false,
        false,
        None::<&str>,
    )?;
    // View > Syntax：固定模式清单的受限单选子菜单；初始全部禁用且不勾选，前端注册
    // 监听并武装同步后经 update_syntax_menu 启用并同步唯一勾选项。
    let syntax_check_items = SYNTAX_MODES
        .iter()
        .map(|(mode, label)| {
            CheckMenuItem::with_id(
                app_handle,
                format!("{APP_SYNTAX_MENU_PREFIX}{mode}"),
                *label,
                false,
                false,
                None::<&str>,
            )
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let syntax_item_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = syntax_check_items
        .iter()
        .map(|item| item as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let syntax_submenu = Submenu::with_id_and_items(
        app_handle,
        APP_SYNTAX_SUBMENU_ID,
        "Syntax",
        true,
        &syntax_item_refs,
    )?;
    let window_menu = Submenu::with_id_and_items(
        app_handle,
        "Window",
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app_handle, None)?,
            &PredefinedMenuItem::maximize(app_handle, None)?,
            &PredefinedMenuItem::separator(app_handle)?,
            &PredefinedMenuItem::close_window(app_handle, None)?,
        ],
    )?;
    let help_menu = Submenu::with_id_and_items(app_handle, "Help", "Help", true, &[])?;

    Menu::with_items(
        app_handle,
        &[
            &Submenu::with_items(
                app_handle,
                pkg_info.name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(app_handle, None, Some(about_metadata))?,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &PredefinedMenuItem::services(app_handle, None)?,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &PredefinedMenuItem::hide(app_handle, None)?,
                    &PredefinedMenuItem::hide_others(app_handle, None)?,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &quit_item,
                ],
            )?,
            &Submenu::with_id_and_items(
                app_handle,
                FILE_MENU_ID,
                "File",
                true,
                &[
                    &open_item,
                    &save_item,
                    &save_as_item,
                    &open_containing_folder_item,
                    &export_submenu,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &PredefinedMenuItem::close_window(app_handle, None)?,
                ],
            )?,
            &Submenu::with_id_and_items(
                app_handle,
                EDIT_MENU_ID,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app_handle, None)?,
                    &PredefinedMenuItem::redo(app_handle, None)?,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &PredefinedMenuItem::cut(app_handle, None)?,
                    &PredefinedMenuItem::copy(app_handle, None)?,
                    &PredefinedMenuItem::paste(app_handle, None)?,
                    &PredefinedMenuItem::select_all(app_handle, None)?,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &fill_column_sequence_item,
                    &format_code_block_item,
                ],
            )?,
            &Submenu::with_items(
                app_handle,
                "View",
                true,
                &[
                    &word_wrap_item,
                    &column_ruler_item,
                    &preview_item,
                    &wysiwyg_item,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &syntax_submenu,
                    &PredefinedMenuItem::separator(app_handle)?,
                    &PredefinedMenuItem::fullscreen(app_handle, None)?,
                ],
            )?,
            &window_menu,
            &help_menu,
        ],
    )
}

#[cfg(not(target_os = "macos"))]
fn build_app_menu(app_handle: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    Menu::default(app_handle)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(export::ExportState::default())
        .manage(DocumentStore::default())
        .manage(ipc::SystemOpenQueue::default())
        .manage(ExitGuard::default())
        .manage(EditorMenuRevision::default())
        .setup(|app| {
            let watcher = external_watch::ExternalWatchService::new(app.handle().clone())?;
            app.manage(watcher);
            app.manage(ipc::SessionRestoreCursor::default());
            if let Ok(manifests) = session_restore::SessionManifestStore::from_app(app.handle()) {
                app.manage(manifests);
            }
            Ok(())
        })
        .menu(build_app_menu)
        .on_menu_event(|app_handle, event| {
            let id = event.id().as_ref();
            if id == APP_QUIT_MENU_ID {
                emit_app_exit_requested(app_handle);
            } else if let Some(command) = EDITOR_MENU_COMMANDS
                .iter()
                .find_map(|&(item_id, command)| (id == item_id).then_some(command))
            {
                let Some(item) = editor_menu_item(app_handle, id) else {
                    return;
                };
                let state = app_handle.state::<EditorMenuRevision>();
                // macOS 点击 check item 时已先切换自身勾选。勾选只跟随最后成功应用的投影：
                // 在做出任何决定前先恢复为该投影的勾选，被接受的命令随后由前端的新投影
                // 更新最终状态；过期、禁用、无窗口或发送失败的点击因此不会留下错误勾选。
                if let MenuItemKind::Check(check) = &item {
                    if let Some(trusted) = state.view_mode_checked(command) {
                        let _ = check.set_checked(trusted);
                    }
                }
                let enabled = match &item {
                    MenuItemKind::MenuItem(item) => item.is_enabled(),
                    MenuItemKind::Check(item) => item.is_enabled(),
                    _ => Ok(false),
                };
                if !enabled.unwrap_or(false) {
                    return;
                }
                let Some(window) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) else {
                    return;
                };
                let Some(payload) = state.command(command) else {
                    return;
                };
                #[cfg(target_os = "macos")]
                if matches!(window.is_visible(), Ok(false)) {
                    show_main_window(app_handle);
                }
                let _ = window.emit_to(MAIN_WINDOW_LABEL, EDITOR_MENU_COMMAND_EVENT, payload);
            } else if matches!(id, APP_WORD_WRAP_MENU_ID | APP_COLUMN_RULER_MENU_ID) {
                // macOS check item 点击时已先切换自身勾选；读取切换后的值单向通知前端。
                let Some(item) = view_toggle_menu_item(app_handle, id) else {
                    return;
                };
                let Ok(enabled) = item.is_checked() else {
                    return;
                };
                let changed_event = if id == APP_WORD_WRAP_MENU_ID {
                    WORD_WRAP_CHANGED_EVENT
                } else {
                    COLUMN_RULER_CHANGED_EVENT
                };
                if app_handle
                    .emit(changed_event, ViewToggleChanged { enabled })
                    .is_err()
                {
                    // 事件发送失败：恢复点击前勾选，前端状态保持不变。
                    let _ = item.set_checked(!enabled);
                }
            } else if let Some(mode) = id
                .strip_prefix(APP_SYNTAX_MENU_PREFIX)
                .filter(|mode| syntax_mode_is_supported(mode))
            {
                // 固定清单内的模式项被点击：先就地修复为单选勾选，再向前端发明确载荷；
                // 事件发送失败时恢复点击前勾选（macOS 点击已先切换自身勾选，入口值需
                // 取反重建点击前状态），避免菜单展示不可信状态。前端采用与否由标签状态
                // 决定，菜单勾选随后经 update_syntax_menu 对齐。
                let Some(index) = SYNTAX_MODES.iter().position(|(known, _)| *known == mode) else {
                    return;
                };
                let Some(items) = syntax_menu_items(app_handle) else {
                    return;
                };
                let entry_checked: Vec<bool> = items
                    .iter()
                    .map(|item| item.is_checked().unwrap_or(false))
                    .collect();
                let previous = syntax_pre_click_checked(&entry_checked, index);
                for (item_index, item) in items.iter().enumerate() {
                    let _ = item.set_checked(item_index == index);
                }
                if app_handle
                    .emit(
                        SYNTAX_MODE_CHANGED_EVENT,
                        SyntaxModeChanged {
                            mode: mode.to_owned(),
                        },
                    )
                    .is_err()
                {
                    for (item_index, item) in items.iter().enumerate() {
                        let _ = item.set_checked(previous[item_index]);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            health_check,
            export::export_markdown_pdf,
            export::export_markdown_docx,
            ipc::select_and_open_document,
            ipc::take_system_open_request,
            ipc::read_document_content,
            ipc::restore_next_session_document,
            ipc::update_open_files_manifest,
            ipc::prepare_external_reload,
            ipc::retry_external_reload,
            ipc::refresh_external_document,
            ipc::prepare_external_conflict,
            ipc::save_document,
            ipc::prepare_save_as,
            ipc::pick_save_directory,
            ipc::preview_save_target,
            ipc::save_document_as_at,
            ipc::cancel_conflict,
            ipc::reload_from_conflict,
            ipc::force_overwrite,
            ipc::check_target_exists,
            ipc::open_containing_folder,
            ipc::close_document,
            request_app_exit,
            initialize_word_wrap_menu,
            initialize_column_ruler_menu,
            update_syntax_menu,
            sync_editor_menu
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| match event {
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } if label == MAIN_WINDOW_LABEL => {
                app_handle.state::<EditorMenuRevision>().reset();
                for (id, _) in EDITOR_MENU_COMMANDS {
                    match editor_menu_item(app_handle, id) {
                        Some(MenuItemKind::MenuItem(item)) => {
                            let _ = item.set_enabled(false);
                        }
                        Some(MenuItemKind::Check(item)) => {
                            let _ = item.set_checked(false);
                            let _ = item.set_enabled(false);
                        }
                        _ => {}
                    }
                }
            }
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }),
                ..
            } if label == MAIN_WINDOW_LABEL => {
                app_handle
                    .state::<ipc::SystemOpenQueue>()
                    .enqueue_paths(ipc::SystemOpenSource::DragDrop, paths);
                let _ = app_handle.emit(ipc::SYSTEM_OPEN_REQUESTED_EVENT, ());
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                app_handle
                    .state::<ipc::SystemOpenQueue>()
                    .enqueue_urls(&urls);
                // 冷启动的 Opened 可能早于配置窗口注册完成；同步重建会与 Tauri 的
                // 启动窗口冲突。排到事件循环下一拍后再显示或按需重建窗口。
                schedule_show_main_window(app_handle);
                let _ = app_handle.emit(ipc::SYSTEM_OPEN_REQUESTED_EVENT, ());
            }
            tauri::RunEvent::ExitRequested { api, .. } => {
                let guard = app_handle.state::<ExitGuard>();
                if should_guard_user_exit(&guard) {
                    api.prevent_exit();
                    emit_app_exit_requested(app_handle);
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } => {
                if !has_visible_windows {
                    show_main_window(app_handle);
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn health_check_identifies_the_document_core() {
        assert_eq!(
            health_check(),
            HealthStatus {
                service: "document-core",
                version: env!("CARGO_PKG_VERSION"),
            }
        );
    }

    #[test]
    fn guards_every_user_initiated_exit() {
        // 用户发起的退出没有 Rust 侧程序化标记，一律拦截并交还前端，不依赖前端异步武装的状态。
        let guard = ExitGuard::default();
        assert!(should_guard_user_exit(&guard));
    }

    #[test]
    fn allows_exactly_one_programmatic_exit() {
        // request_app_exit 触发的程序化退出经 Rust 侧一次性标记放行，避免循环拦截。
        let guard = ExitGuard::default();
        guard
            .programmatic_exit_requested
            .store(true, Ordering::SeqCst);
        assert!(!should_guard_user_exit(&guard));
        assert!(should_guard_user_exit(&guard));
    }

    fn projection(revision: u64) -> EditorMenuProjection {
        EditorMenuProjection {
            revision,
            open: true,
            save: true,
            save_as: true,
            open_containing_folder: true,
            export: false,
            fill_column_sequence: false,
            format_code_block: false,
            view_mode: EditorViewMode {
                preview_available: false,
                wysiwyg_available: false,
                preview_checked: false,
                wysiwyg_checked: false,
            },
        }
    }

    fn view_mode(preview_checked: bool, wysiwyg_checked: bool) -> EditorViewMode {
        EditorViewMode {
            preview_available: true,
            wysiwyg_available: true,
            preview_checked,
            wysiwyg_checked,
        }
    }

    #[test]
    fn queued_click_keeps_its_revision_when_a_newer_projection_is_published_first() {
        use std::sync::{Arc, mpsc};
        let revision = Arc::new(EditorMenuRevision::default());
        apply_editor_menu_projection(&revision, 0, projection(1), |_| Ok(())).unwrap();

        // Tauri's main-thread dispatcher runs inline on the UI thread and queues worker calls.
        let ui_thread = std::thread::current().id();
        let (sender, receiver) = mpsc::channel::<Box<dyn FnOnce() + Send>>();
        let clicked = revision.clone();
        sender
            .send(Box::new(move || {
                for command in [
                    "save",
                    "save-as",
                    "open-containing-folder",
                    "export-pdf",
                    "export-docx",
                    "fill-column-sequence",
                    "format-code-block",
                ] {
                    assert_eq!(clicked.command(command).unwrap().revision, 1);
                }
            }))
            .unwrap();
        let target = revision.clone();
        queue_editor_menu_update(
            move |update| {
                if std::thread::current().id() == ui_thread {
                    update();
                    Ok(())
                } else {
                    sender.send(update)
                }
            },
            move || {
                apply_editor_menu_projection(&target, 0, projection(2), |_| Ok(())).unwrap();
            },
        );
        // B requested its projection before the event loop delivered A's queued click.
        for _ in 0..2 {
            receiver
                .recv_timeout(std::time::Duration::from_secs(5))
                .unwrap()();
        }
        assert_eq!(revision.command("save-as").unwrap().revision, 2);
    }

    #[test]
    fn stale_or_failed_projection_does_not_publish_its_revision() {
        let revision = EditorMenuRevision::default();
        let applied = Mutex::new(Vec::new());
        let record = |projection: EditorMenuProjection| -> Result<(), String> {
            applied.lock().unwrap().push(projection);
            Ok(())
        };
        let mut current = projection(2);
        current.format_code_block = true;
        current.open_containing_folder = false;
        current.export = true;
        apply_editor_menu_projection(&revision, 0, current, record).unwrap();
        apply_editor_menu_projection(&revision, 0, projection(1), record).unwrap();
        assert_eq!(revision.command("save").unwrap().revision, 2);
        assert_eq!(*applied.lock().unwrap(), [current]);

        apply_editor_menu_projection(&revision, 0, projection(3), |_| {
            Err("menu item is unavailable".to_owned())
        })
        .unwrap_err();
        assert_eq!(revision.command("save").unwrap().revision, 2);
    }

    #[test]
    fn disarmed_revision_emits_no_command() {
        let revision = EditorMenuRevision::default();
        assert!(revision.command("open").is_none());
        apply_editor_menu_projection(&revision, 0, projection(1), |_| Ok(())).unwrap();
        assert_eq!(revision.command("open").unwrap().command, "open");
        revision.reset();
        apply_editor_menu_projection(&revision, 0, projection(9), |_| panic!("destroyed window"))
            .unwrap();
        assert!(revision.command("save").is_none());
        apply_editor_menu_projection(&revision, 1, projection(1), |_| Ok(())).unwrap();
        assert_eq!(revision.command("save").unwrap().revision, 1);
    }

    #[test]
    fn queued_view_mode_click_restores_the_previous_projection_check() {
        use std::sync::{Arc, mpsc};
        let revision = Arc::new(EditorMenuRevision::default());
        let mut first = projection(1);
        first.view_mode = view_mode(true, false);
        apply_editor_menu_projection(&revision, 0, first, |_| Ok(())).unwrap();

        // Tauri's main-thread dispatcher runs inline on the UI thread and queues worker calls.
        let ui_thread = std::thread::current().id();
        let (sender, receiver) = mpsc::channel::<Box<dyn FnOnce() + Send>>();
        let clicked = revision.clone();
        sender
            .send(Box::new(move || {
                // AppKit 已先把 Preview 切为未勾选；桥接必须按 A 的投影恢复为勾选，
                // 并且命令仍携带 A 的版本。
                assert_eq!(clicked.view_mode_checked("preview"), Some(true));
                assert_eq!(clicked.command("preview").unwrap().revision, 1);
            }))
            .unwrap();
        let target = revision.clone();
        queue_editor_menu_update(
            move |update| {
                if std::thread::current().id() == ui_thread {
                    update();
                    Ok(())
                } else {
                    sender.send(update)
                }
            },
            move || {
                let mut second = projection(2);
                second.view_mode = view_mode(false, true);
                apply_editor_menu_projection(&target, 0, second, |_| Ok(())).unwrap();
            },
        );
        // B 请求其投影在先，A 的排队点击在后：点击看到的是 A 的可信勾选。
        for _ in 0..2 {
            receiver
                .recv_timeout(std::time::Duration::from_secs(5))
                .unwrap()();
        }
        assert_eq!(revision.view_mode_checked("preview"), Some(false));
        assert_eq!(revision.view_mode_checked("wysiwyg"), Some(true));
        assert_eq!(revision.command("wysiwyg").unwrap().revision, 2);
    }

    #[test]
    fn view_mode_checks_follow_only_successfully_applied_projections() {
        let revision = EditorMenuRevision::default();
        assert_eq!(revision.view_mode_checked("preview"), Some(false));
        assert_eq!(revision.view_mode_checked("wysiwyg"), Some(false));
        assert_eq!(revision.view_mode_checked("open"), None);

        let mut checked = projection(1);
        checked.view_mode = view_mode(false, true);
        apply_editor_menu_projection(&revision, 0, checked, |_| Ok(())).unwrap();
        assert_eq!(revision.view_mode_checked("wysiwyg"), Some(true));
        assert_eq!(revision.view_mode_checked("preview"), Some(false));

        // 过期投影与失败的菜单更新都不改变可信勾选。
        let mut stale = projection(1);
        stale.view_mode = view_mode(true, true);
        apply_editor_menu_projection(&revision, 0, stale, |_| panic!("stale projection applied"))
            .unwrap();
        let mut failing = projection(2);
        failing.view_mode = view_mode(true, true);
        apply_editor_menu_projection(&revision, 0, failing, |_| {
            Err("menu item is unavailable".to_owned())
        })
        .unwrap_err();
        assert_eq!(revision.view_mode_checked("wysiwyg"), Some(true));
        assert_eq!(revision.view_mode_checked("preview"), Some(false));

        // 主窗口销毁后清空勾选。
        revision.reset();
        assert_eq!(revision.view_mode_checked("preview"), Some(false));
        assert_eq!(revision.view_mode_checked("wysiwyg"), Some(false));
    }

    #[test]
    fn preview_can_be_enabled_independently_of_wysiwyg() {
        let revision = EditorMenuRevision::default();
        let mut mermaid = projection(1);
        mermaid.view_mode = EditorViewMode {
            preview_available: true,
            wysiwyg_available: false,
            preview_checked: true,
            wysiwyg_checked: true,
        };
        apply_editor_menu_projection(&revision, 0, mermaid, |applied| {
            assert!(applied.view_mode.preview_available);
            assert!(applied.view_mode.preview_checked);
            assert!(!applied.view_mode.wysiwyg_available);
            assert!(!applied.view_mode.wysiwyg_checked);
            Ok(())
        })
        .unwrap();
        assert_eq!(revision.view_mode_checked("preview"), Some(true));
        assert_eq!(revision.view_mode_checked("wysiwyg"), Some(false));
    }

    #[test]
    fn editor_menu_commands_are_unique_and_dispatch_view_modes_exclusively() {
        // 每个参与投影的菜单项 id 与命令一一对应；两个 View 模式项不能落入 Syntax 前缀
        // 分支，也不与查看偏好项共用 id，否则 on_menu_event 会把它当作其他事件。
        let mut ids = std::collections::HashSet::new();
        let mut commands = std::collections::HashSet::new();
        for (id, command) in EDITOR_MENU_COMMANDS {
            assert!(ids.insert(id), "duplicate menu id {id:?}");
            assert!(commands.insert(command), "duplicate command {command:?}");
        }
        assert_eq!(EDITOR_MENU_COMMANDS.len(), 10);
        // 导出项及其子菜单的 id 不能落入其他菜单事件分支。
        for id in [
            APP_PREVIEW_MENU_ID,
            APP_WYSIWYG_MENU_ID,
            APP_EXPORT_SUBMENU_ID,
            APP_EXPORT_PDF_MENU_ID,
            APP_EXPORT_DOCX_MENU_ID,
        ] {
            assert!(!id.starts_with(APP_SYNTAX_MENU_PREFIX));
            assert!(!matches!(
                id,
                APP_WORD_WRAP_MENU_ID | APP_COLUMN_RULER_MENU_ID
            ));
        }
        let command_of = |target: &str| {
            EDITOR_MENU_COMMANDS
                .iter()
                .find(|(_, command)| *command == target)
                .map(|(id, _)| *id)
        };
        assert_eq!(
            command_of("open-containing-folder"),
            Some(APP_OPEN_CONTAINING_FOLDER_MENU_ID)
        );
        // 两个导出格式各自固定映射到 Export 子菜单内的项，不与子菜单本身的 id 混用。
        assert_eq!(command_of("export-pdf"), Some(APP_EXPORT_PDF_MENU_ID));
        assert_eq!(command_of("export-docx"), Some(APP_EXPORT_DOCX_MENU_ID));
        assert_eq!(
            command_of("fill-column-sequence"),
            Some(APP_FILL_COLUMN_SEQUENCE_MENU_ID)
        );
        assert_eq!(command_of("preview"), Some(APP_PREVIEW_MENU_ID));
        assert_eq!(
            command_of("format-code-block"),
            Some(APP_FORMAT_CODE_BLOCK_MENU_ID)
        );
        assert_eq!(command_of("wysiwyg"), Some(APP_WYSIWYG_MENU_ID));
    }

    #[test]
    fn syntax_modes_are_unique_complete_menu_ids() {
        // 固定模式清单唯一、文案非空，且菜单 id 与 `LanguageMode` 一一对应。
        let mut seen = std::collections::HashSet::new();
        for (mode, label) in SYNTAX_MODES {
            assert!(
                seen.insert(*mode),
                "duplicate syntax mode {mode:?} in SYNTAX_MODES"
            );
            assert!(!label.trim().is_empty(), "empty label for mode {mode:?}");
            let menu_id = format!("{APP_SYNTAX_MENU_PREFIX}{mode}");
            assert_eq!(
                menu_id.strip_prefix(APP_SYNTAX_MENU_PREFIX),
                Some(*mode),
                "menu id must round-trip to its mode"
            );
        }
        assert_eq!(SYNTAX_MODES.len(), 15);
        assert!(seen.contains("plain-text"));
        assert!(seen.contains("mermaid"));
    }

    #[test]
    fn syntax_mode_support_rejects_unlisted_modes() {
        // 只有固定清单内的模式可经菜单 id 解析并被命令接受；前缀本身、空串或未知模式
        // 一律拒绝，避免任意字符串进入事件载荷。
        for mode in ["plain-text", "java", "markdown", "mermaid"] {
            assert!(syntax_mode_is_supported(mode));
        }
        for value in [
            "",
            "cobol",
            "java2",
            APP_SYNTAX_MENU_PREFIX,
            "textora-syntax-java",
        ] {
            assert!(
                !syntax_mode_is_supported(value),
                "unexpected accept {value:?}"
            );
        }
    }

    #[test]
    fn syntax_rollback_restores_pre_click_checked_for_already_checked_item() {
        // 事件发送失败时点击已勾选项：macOS 已先把该项切换为未勾选，回滚必须恢复为
        // 点击前的勾选，而不是入口读到的全未勾选。
        let entry_checked = [false, false, false];
        assert_eq!(
            syntax_pre_click_checked(&entry_checked, 1),
            vec![false, true, false]
        );
    }

    #[test]
    fn syntax_rollback_restores_pre_click_checked_for_unchecked_item() {
        // 事件发送失败时点击未勾选项：macOS 已先勾选被点击项，回滚必须只保留点击前
        // 原勾选项，清除被点击项，而不是恢复成双勾选。
        let entry_checked = [true, true, false];
        assert_eq!(
            syntax_pre_click_checked(&entry_checked, 1),
            vec![true, false, false]
        );
    }
}
