import * as vscode from 'vscode';
import { WorkPackage, Activity, Status } from '../api/types';
import { DataService } from '../services/data';
import { marked } from 'marked';

/**
 * WebView panel for viewing and adding activities
 */
export class ActivitiesPanel {
  private static currentPanel: ActivitiesPanel | undefined;
  /** Bumped when panels are closed so an in-flight open cannot revive the previous workspace. */
  private static session = 0;
  private readonly panel: vscode.WebviewPanel;
  private readonly dataService: DataService;
  private workPackage: WorkPackage;
  private instanceUrl: string;
  private activities: Activity[] = [];
  private statuses: Status[] = [];
  private disposables: vscode.Disposable[] = [];

  private constructor(
    panel: vscode.WebviewPanel,
    dataService: DataService,
    workPackage: WorkPackage,
    instanceUrl: string
  ) {
    this.panel = panel;
    this.dataService = dataService;
    this.workPackage = workPackage;
    this.instanceUrl = ActivitiesPanel.normalizeInstanceUrl(instanceUrl);

    // Set up event handlers
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      message => this.handleMessage(message),
      null,
      this.disposables
    );

    // Load initial data
    this.loadData();
  }

  /**
   * Close the activities panel so a workspace switch cannot keep showing the previous instance.
   */
  public static closeAll(): void {
    ActivitiesPanel.session++;
    ActivitiesPanel.currentPanel?.panel.dispose();
  }

  private static normalizeInstanceUrl(instanceUrl: string): string {
    return instanceUrl.replace(/\/$/, '');
  }

  /**
   * Create or show the activities panel.
   * instanceUrl is the active workspace URL, not openproject.instanceUrl.
   */
  public static async createOrShow(
    extensionUri: vscode.Uri,
    dataService: DataService,
    workPackageId: number,
    instanceUrl: string
  ): Promise<void> {
    const session = ActivitiesPanel.session;
    const column = vscode.window.activeTextEditor
      ? vscode.window.activeTextEditor.viewColumn
      : undefined;

    // If we already have a panel, show it
    if (ActivitiesPanel.currentPanel) {
      ActivitiesPanel.currentPanel.panel.reveal(column);
      ActivitiesPanel.currentPanel.instanceUrl = ActivitiesPanel.normalizeInstanceUrl(instanceUrl);
      if (ActivitiesPanel.currentPanel.workPackage.id !== workPackageId) {
        // If switching WP, needs reload. Ideally navigate.
        // For now, simpler to just load new data into existing panel or recreate.
        // Let's rely on disposing and creating new for simplicity if ID differs,
        // or just loadData with new ID?
        // But workPackage property is readonly-ish in my design? No.
        // Let's fetch the new WP and update.
        try {
          const wp = await dataService.getWorkPackage(workPackageId);
          if (session !== ActivitiesPanel.session || !ActivitiesPanel.currentPanel) {
            return;
          }
          if (wp) {
            ActivitiesPanel.currentPanel.workPackage = wp;
            ActivitiesPanel.currentPanel.loadData();
          }
        } catch (e) {
          vscode.window.showErrorMessage(vscode.l10n.t('Failed to switch work package'));
        }
      }
      return;
    }

    // Fetch initial data
    let workPackage: WorkPackage;
    try {
      const wp = await dataService.getWorkPackage(workPackageId);
      if (session !== ActivitiesPanel.session) {
        return;
      }
      if (!wp) {
        throw new Error(vscode.l10n.t('Work package not found'));
      }
      workPackage = wp;
    } catch (error) {
      if (session !== ActivitiesPanel.session) {
        return;
      }
      vscode.window.showErrorMessage(vscode.l10n.t('Failed to load work package: {0}', String(error)));
      return;
    }

    if (session !== ActivitiesPanel.session) {
      return;
    }

    // Otherwise, create a new panel
    const panel = vscode.window.createWebviewPanel(
      'openprojectActivities',
      `Activities: ${workPackage.subject}`,
      column || vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true
      }
    );

    if (session !== ActivitiesPanel.session) {
      panel.dispose();
      return;
    }

    ActivitiesPanel.currentPanel = new ActivitiesPanel(panel, dataService, workPackage, instanceUrl);
  }

  /**
   * Load activities and statuses
   */
  private async loadData(): Promise<void> {
    try {
      this.panel.webview.html = this.getLoadingHtml();

      // Load fresh work package data, activities and statuses in parallel
      [this.workPackage, this.activities, this.statuses] = await Promise.all([
        // DataService returns WP | undefined, so we assert or handle
        this.dataService.getWorkPackage(this.workPackage.id).then(wp => wp || this.workPackage),
        this.dataService.getWorkPackageActivities(this.workPackage.id),
        this.dataService.getStatuses()
      ]);

      // Update the webview
      await this.updateWebview();
    } catch (error) {
      vscode.window.showErrorMessage(
        vscode.l10n.t('Failed to load activities: {0}', error instanceof Error ? error.message : 'Unknown error')
      );
      this.panel.webview.html = this.getErrorHtml(error as Error);
    }
  }

  /**
   * Handle messages from the webview
   */
  private async handleMessage(message: { type: string; comment?: string; statusId?: number }): Promise<void> {
    switch (message.type) {
      case 'addComment':
        if (message.comment) {
          await this.handleAddComment(message.comment);
        }
        break;
      case 'changeStatus':
        if (message.statusId !== undefined) {
          await this.handleChangeStatus(message.statusId);
        }
        break;
      case 'refresh':
        await this.loadData();
        break;
      case 'requestAttachment':
        await this.handleRequestAttachment();
        break;
      case 'requestUserMention':
        await this.handleRequestUserMention();
        break;
    }
  }

  /**
   * Handle adding a comment
   */
  private async handleAddComment(comment: string): Promise<void> {
    try {
      await this.dataService.addComment(this.workPackage.id, comment);
      vscode.window.showInformationMessage(vscode.l10n.t('Comment added (or queued)!'));
      await this.loadData(); // Reload to show new comment
    } catch (error) {
      vscode.window.showErrorMessage(
        vscode.l10n.t('Failed to add comment: {0}', error instanceof Error ? error.message : 'Unknown error')
      );
    }
  }

  /**
   * Handle changing status
   */
  private async handleChangeStatus(statusId: number): Promise<void> {
    try {
      await this.dataService.changeStatus(
        this.workPackage.id,
        statusId,
        this.workPackage.lockVersion
      );
      vscode.window.showInformationMessage(vscode.l10n.t('✓ Status updated successfully'));
      await this.loadData(); // Reload to show status change
    } catch (error: any) {
      // Extract detailed error from API response
      const apiError = error.response?.data;
      const errorMessage = apiError?._embedded?.errors?.[0]?.message ||
        apiError?.message ||
        error.message ||
        'Unknown error';
      vscode.window.showErrorMessage(
        vscode.l10n.t('Failed to update status: {0}', errorMessage)
      );
    }

  }

  /**
   * Handle attachment request
   */
  private async handleRequestAttachment(): Promise<void> {
    const uris = await vscode.window.showOpenDialog({
      canSelectMany: false,
      openLabel: 'Attach'
    });

    if (uris && uris.length > 0) {
      try {
        await vscode.window.withProgress({
          location: vscode.ProgressLocation.Notification,
          title: vscode.l10n.t("Uploading attachment..."),
          cancellable: false
        }, async () => {
          await this.dataService.addAttachment(this.workPackage.id, uris[0].fsPath);
        });
        vscode.window.showInformationMessage(vscode.l10n.t('File attached successfully'));
        await this.loadData();
      } catch (error: any) {
        vscode.window.showErrorMessage(vscode.l10n.t('Failed to attach file: {0}', error.message || error));
      }
    }
  }

  /**
   * Handle user mention request
   */
  private async handleRequestUserMention(): Promise<void> {
    try {
      // Prefer _embedded project if available, otherwise try to parse from link
      let projectId: number | undefined;

      if (this.workPackage._embedded?.project?.id) {
        projectId = this.workPackage._embedded.project.id;
      } else if (this.workPackage._links.project && 'href' in this.workPackage._links.project) {
        const href = (this.workPackage._links.project as any).href;
        const parts = href.split('/');
        projectId = parseInt(parts[parts.length - 1]);
      }

      if (!projectId) {
        vscode.window.showErrorMessage(vscode.l10n.t('Could not determine project context for mentions.'));
        return;
      }

      const users = await this.dataService.getProjectUsers(projectId);

      const selected = await vscode.window.showQuickPick(users.map(u => ({
        label: u.name,
        description: u.email,
        detail: `ID: ${u.id}`,
        user: u
      })), {
        placeHolder: vscode.l10n.t('Select a user to mention'),
        matchOnDescription: true
      });

      if (selected) {
        // OpenProject format: @"User Name"
        const mentionText = `@"${selected.user.name}" `;
        this.panel.webview.postMessage({ type: 'insertText', text: mentionText });
      }
    } catch (error: any) {
      // Fallback if permission denied or other error
      vscode.window.showErrorMessage(`Failed to fetch project users: ${error.message || error}`);
    }
  }

  /**
   * Update the webview content
   */
  /**
   * Update the webview content
   */
  private async updateWebview(): Promise<void> {
    this.panel.webview.html = await this.getHtmlForWebview();
  }

  /**
   * Replace images with Base64
   */
  private async replaceImagesWithBase64(html: string): Promise<string> {
    const imgRegex = /<img[^>]+src=(['"])([^'"]+)\1/g;
    const matches = [...html.matchAll(imgRegex)];

    let newHtml = html;
    const instanceUrl = this.instanceUrl;

    const replacements = new Map<string, string>();

    for (const match of matches) {
      const src = match[2];
      if (src.startsWith('data:')) continue;

      if (replacements.has(src)) {
        continue;
      }

      let fullUrl = src;
      if (src.startsWith('/')) {
        const baseUrl = instanceUrl.replace(/\/$/, '');
        const path = src.replace(/^\//, '');
        fullUrl = `${baseUrl}/${path}`;
      }

      try {
        const base64 = await this.dataService.fetchImageAsBase64(fullUrl);
        replacements.set(src, base64);
      } catch (e) {
        console.warn(`Failed to load image: ${fullUrl}`);
      }
    }

    for (const [src, base64] of replacements) {
      // Replace src="..." or src='...' specifically
      newHtml = newHtml.split(`src="${src}"`).join(`src="${base64}"`);
      newHtml = newHtml.split(`src='${src}'`).join(`src='${base64}'`);
    }
    return newHtml;
  }

  /**
   * Dispose of the panel
   */
  private dispose(): void {
    ActivitiesPanel.currentPanel = undefined;
    this.panel.dispose();
  }

  /**
   * Generate HTML for loading state
   */
  private getLoadingHtml(): string {
    return `<!DOCTYPE html>
      <html>
        <head>
          <style>
            body { display: flex; justify-content: center; align-items: center; height: 100vh; }
          </style>
        </head>
        <body>
          <div>${vscode.l10n.t('Loading activities...')}</div>
        </body>
      </html>`;
  }

  /**
   * Generate HTML for error state
   */
  private getErrorHtml(error: Error): string {
    return `<!DOCTYPE html>
      <html>
        <head>
          <style>
            body { padding: 20px; font-family: sans-serif; }
            .error { color: #f44336; }
          </style>
        </head>
        <body>
          <h2 class="error">${vscode.l10n.t('Error')}</h2>
          <p>${error.message}</p>
        </body>
      </html>`;
  }

  /**
   * Generate HTML for the webview
   */
  private async getHtmlForWebview(): Promise<string> {
    const currentStatus = this.workPackage._embedded?.status;
    const statusOptions = this.statuses
      .map(s => `<option value="${s.id}" ${s.id === currentStatus?.id ? 'selected' : ''}>${s.name}</option>`)
      .join('');

    const sortedActivities = this.activities
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const activityItems = await Promise.all(sortedActivities.map(async activity => {
      const user = activity._embedded?.user?.name || vscode.l10n.t('Unknown');
      const date = new Date(activity.createdAt).toLocaleString();
      const isComment = activity._type === 'Activity::Comment';

      let content = '';
      if (isComment && activity.comment) {
        let parsed = marked.parse(activity.comment.raw) as string;
        content = await this.replaceImagesWithBase64(parsed);
      } else if (activity.details && activity.details.length > 0) {
        content = activity.details.map(d => d.html).join('<br>');
      }

      return `
      <div class="activity ${isComment ? 'comment' : 'change'}">
        <div class="activity-header">
          <strong>${user}</strong>
          <span class="date">${date}</span>
        </div>
        <div class="activity-content">${content}</div>
      </div>
    `;
    }));

    const activitiesHtml = activityItems.join('');

    const templates = vscode.workspace.getConfiguration('openproject').get<string[]>('commentTemplates', []);
    const templatesHtml = templates.length > 0 ? `
            <div class="template-selector">
                <select id="templateSelect">
                    <option value="">${vscode.l10n.t('Insert template...')}</option>
                    ${templates.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('')}
                </select>
            </div>
        ` : '';

    let descriptionHtml = '';
    if (this.workPackage.description?.html) {
      descriptionHtml = await this.replaceImagesWithBase64(this.workPackage.description.html);
    }

    return `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        body {
          padding: 20px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          line-height: 1.6;
        }
        
        .header {
          border-bottom: 2px solid #e0e0e0;
          padding-bottom: 20px;
          margin-bottom: 20px;
        }
        
        .wp-title {
          font-size: 24px;
          font-weight: bold;
          margin-bottom: 10px;
        }
        
        .wp-meta {
          display: flex;
          gap: 20px;
          align-items: center;
          color: #666;
          font-size: 14px;
          margin-bottom: 15px;
        }
        
        .wp-description {
          background: #f5f5f5;
          padding: 15px;
          border-radius: 5px;
          margin-bottom: 15px;
        }
        
        .wp-description h4 {
          margin: 0 0 10px 0;
          font-size: 14px;
          font-weight: 600;
          color: #333;
        }
        
        .wp-description-content {
          color: #444;
          line-height: 1.6;
        }
        
        .wp-people {
          display: flex;
          gap: 30px;
          margin-top: 15px;
        }
        
        .wp-person {
          display: flex;
          flex-direction: column;
        }
        
        .wp-person-label {
          font-size: 12px;
          color: #666;
          margin-bottom: 4px;
        }
        
        .wp-person-name {
          font-weight: 600;
          color: #333;
        }
        
        .status-selector {
          padding: 8px 12px;
          font-size: 14px;
          border-radius: 4px;
          border: 1px solid #ccc;
        }
        
        .activities {
          margin-top: 20px;
        }
        
        .activity {
          border-left: 3px solid #2196F3;
          padding: 15px;
          margin-bottom: 20px;
          background: rgba(33, 150, 243, 0.05);
          border-radius: 4px;
        }
        
        .activity.change {
          border-left-color: #FF9800;
          background: rgba(255, 152, 0, 0.05);
        }
        
        .activity-header {
          display: flex;
          justify-content: space-between;
          margin-bottom: 10px;
          font-size: 14px;
        }
        
        .date {
          color: #666;
        }
        
        .activity-content {
          margin-top: 10px;
        }
        
        .comment-form {
          margin-top: 30px;
          padding: 20px;
          background: rgba(0, 0, 0, 0.05);
          border-radius: 4px;
        }
        
        .comment-form textarea {
          width: 100%;
          min-height: 100px;
          padding: 10px;
          box-sizing: border-box;
          font-family: inherit;
          font-size: 14px;
          border: 1px solid #ccc;
          border-radius: 4px;
        }

        .comment-actions {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-top: 10px;
        }
        
        button {
          padding: 10px 20px;
          background: #2196F3;
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
          font-size: 14px;
        }

        button.secondary {
            background: #e0e0e0;
            color: #333;
        }
        
        button:hover {
          opacity: 0.9;
        }

        .template-selector {
          margin-bottom: 10px;
        }
        
        .template-selector select {
          padding: 8px;
          width: 100%;
          border: 1px solid #ccc;
          border-radius: 4px;
          background-color: var(--vscode-dropdown-background);
          color: var(--vscode-dropdown-foreground);
          border-color: var(--vscode-dropdown-border);
        }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="wp-title">#${this.workPackage.id}: ${this.workPackage.subject}</div>
        <div class="wp-meta">
          <label>
            Status:
            <select class="status-selector" id="statusSelector">
              ${statusOptions}
            </select>
          </label>
        </div>
        
        ${descriptionHtml ? `
        <div class="wp-description">
          <h4>${vscode.l10n.t('Description')}</h4>
          <div class="wp-description-content">
            ${descriptionHtml}
          </div>
        </div>
        ` : ''}
        
        <div class="wp-people">
          ${this.workPackage._embedded?.assignee ? `
          <div class="wp-person">
            <div class="wp-person-label">${vscode.l10n.t('Assigned to')}</div>
            <div class="wp-person-name">${this.workPackage._embedded.assignee.name}</div>
          </div>
          ` : ''}
          
          ${this.workPackage._embedded?.responsible ? `
          <div class="wp-person">
            <div class="wp-person-label">${vscode.l10n.t('Accountable')}</div>
            <div class="wp-person-name">${this.workPackage._embedded.responsible.name}</div>
          </div>
          ` : ''}
        </div>
      </div>
      
      <div class="activities">
        <h3>${vscode.l10n.t('Activities ({0})', this.activities.length)}</h3>
        ${activitiesHtml || `<p>${vscode.l10n.t('No activities yet')}</p>`}
      </div>
      
      <div class="comment-form">
        <h3>${vscode.l10n.t('Add Comment')}</h3>
        ${templatesHtml}
        <textarea id="commentInput" placeholder="${vscode.l10n.t('Write your comment here (Markdown supported)...')}"></textarea>
        <div class="comment-actions">
            <div>
              <button id="addAttachmentBtn" class="secondary" title="${vscode.l10n.t('Attach file')}">📎 ${vscode.l10n.t('Attach')}</button>
              <button id="mentionBtn" class="secondary" title="${vscode.l10n.t('Mention user')}">@ ${vscode.l10n.t('Mention')}</button>
            </div>
            <button id="submitComment">${vscode.l10n.t('Add Comment')}</button>
        </div>
      </div>
      
      <script>
        const vscode = acquireVsCodeApi();
        
        // Status change handler
        document.getElementById('statusSelector').addEventListener('change', (e) => {
          const statusId = parseInt(e.target.value);
          vscode.postMessage({ type: 'changeStatus', statusId });
        });
        
        // Comment submission handler
        document.getElementById('submitComment').addEventListener('click', () => {
          const comment = document.getElementById('commentInput').value;
          if (comment.trim()) {
            vscode.postMessage({ type: 'addComment', comment });
            document.getElementById('commentInput').value = '';
          }
        });

        // Attachment handler
        document.getElementById('addAttachmentBtn').addEventListener('click', () => {
            vscode.postMessage({ type: 'requestAttachment' });
        });
        
        // Mention handler
        document.getElementById('mentionBtn').addEventListener('click', () => {
            vscode.postMessage({ type: 'requestUserMention' });
        });

        // Handle incoming messages
        window.addEventListener('message', event => {
            const message = event.data;
            switch (message.type) {
                case 'insertText':
                    const input = document.getElementById('commentInput');
                    const text = message.text;
                    if (input) {
                        // Insert at cursor position
                        const start = input.selectionStart;
                        const end = input.selectionEnd;
                        const val = input.value;
                        input.value = val.substring(0, start) + text + val.substring(end);
                        input.selectionStart = input.selectionEnd = start + text.length;
                        input.focus();
                    }
                    break;
            }
        });

        // Template selector handler
        const templateSelect = document.getElementById('templateSelect');
        if (templateSelect) {
            templateSelect.addEventListener('change', (e) => {
                const text = e.target.value;
                if (text) {
                     const input = document.getElementById('commentInput');
                     const currentVal = input.value;
                     input.value = currentVal ? currentVal + '\\n' + text : text;
                     e.target.value = ""; // Reset
                }
            });
        }
      </script>
    </body>
    </html>`;
  }
}
