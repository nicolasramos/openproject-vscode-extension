import * as vscode from 'vscode';
import { OpenProjectClient } from './api/client';
import { ConfigurationManager } from './utils/config';
import { WorkspaceManager, WorkspaceProfile } from './services/workspaces';
import { ProjectsTreeDataProvider, MyTasksTreeDataProvider, LoadMoreScope } from './views/projectsTreeView';
import { WorkPackageListPreferences, promptForStatusFilter } from './views/listPreferences';
import { ActivitiesPanel } from './views/activitiesPanel';
import { WorkPackage, Status } from './api/types';
import { NotificationService } from './services/notificationService';
import { StorageManager } from './services/storage';
import { NetworkManager } from './services/network';
import { DataService } from './services/data';

/**
 * Extension activation
 */
export async function activate(context: vscode.ExtensionContext) {
    console.log(vscode.l10n.t('OpenProject extension is now active!'));

    // Workspaces own the URL and token. Settings stay in ConfigurationManager.
    const workspaceManager = new WorkspaceManager(context);
    const configManager = new ConfigurationManager(context, workspaceManager);

    // One active client. Switching replaces it; trees never mix two instances.
    let client: OpenProjectClient | null = null;
    let notificationService: NotificationService | null = null;
    let dataService: DataService | null = null;
    let networkManager: NetworkManager | null = null;
    let autoRefreshTimer: NodeJS.Timeout | undefined;

    type ConnectResult = 'connected' | 'missing-token' | 'failed';



    // Filters shared by both trees and restored from globalState.
    const listPreferences = new WorkPackageListPreferences(context.globalState);

    // Create tree data providers
    const projectsProvider = new ProjectsTreeDataProvider(client, listPreferences);
    const myTasksProvider = new MyTasksTreeDataProvider(client, listPreferences);

    // Register tree views
    const projectsTreeView = vscode.window.createTreeView('openproject.projects', {
        treeDataProvider: projectsProvider,
        showCollapseAll: true
    });

    const myTasksTreeView = vscode.window.createTreeView('openproject.myTasks', {
        treeDataProvider: myTasksProvider,
        showCollapseAll: true
    });

    context.subscriptions.push(projectsTreeView, myTasksTreeView);

    const workspaceStatusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    workspaceStatusBar.command = 'openproject.switchWorkspace';
    context.subscriptions.push(workspaceStatusBar);

    function updateWorkspaceStatusBar(): void {
        const active = workspaceManager.getActive();
        if (!active) {
            workspaceStatusBar.text = `$(server) ${vscode.l10n.t('No workspace')}`;
            workspaceStatusBar.tooltip = vscode.l10n.t('Add or switch OpenProject workspace');
        } else {
            workspaceStatusBar.text = `$(server) ${active.name}`;
            workspaceStatusBar.tooltip = vscode.l10n.t('Active OpenProject workspace: {0} ({1})', active.name, active.url);
        }
        workspaceStatusBar.show();
    }

    /**
     * Drop the current client before another workspace is shown.
     * Trees are cleared only when a client was actually connected, so startup
     * does not flash an empty list before the first load.
     */
    function teardownConnection(): void {
        notificationService?.stopPolling();
        notificationService = null;
        const hadClient = client !== null;
        client = null;
        dataService = null;
        if (hadClient) {
            projectsProvider.setClient(null);
            myTasksProvider.setClient(null);
        }
        ActivitiesPanel.closeAll();
        networkManager?.dispose();
        networkManager = null;
    }

    async function connectWorkspace(workspace: WorkspaceProfile): Promise<ConnectResult> {
        teardownConnection();
        updateWorkspaceStatusBar();

        const token = await workspaceManager.getToken(workspace.id);
        if (!token) {
            return 'missing-token';
        }

        const nextClient = new OpenProjectClient(workspace.url, token);
        const nextNetwork = new NetworkManager(nextClient);
        const nextStorage = new StorageManager(context, workspace.id);
        const nextData = new DataService(nextClient, nextStorage, nextNetwork);

        try {
            const connected = await nextClient.testConnection();
            if (!connected) {
                nextNetwork.dispose();
                return 'failed';
            }
        } catch (error) {
            nextNetwork.dispose();
            throw error;
        }

        client = nextClient;
        networkManager = nextNetwork;
        dataService = nextData;
        projectsProvider.setClient(client);
        myTasksProvider.setClient(client);

        notificationService = new NotificationService(
            context,
            client,
            dataService,
            workspace.id,
            configManager.getNotificationsEnabled(),
            configManager.getNotificationsPollInterval()
        );
        notificationService.startPolling();
        updateWorkspaceStatusBar();
        return 'connected';
    }

    function reportConnectResult(
        result: ConnectResult,
        workspace: WorkspaceProfile,
        successMessage?: string,
        failureIsWarning = false
    ): void {
        if (result === 'connected') {
            if (successMessage) {
                vscode.window.showInformationMessage(successMessage);
            }
            return;
        }

        const message = result === 'missing-token'
            ? vscode.l10n.t('API token is missing for workspace "{0}".', workspace.name)
            : vscode.l10n.t('Failed to connect to OpenProject. Please check your configuration.');
        if (failureIsWarning) {
            vscode.window.showWarningMessage(message);
            return;
        }
        vscode.window.showErrorMessage(message);
    }

    function startAutoRefresh(): void {
        if (autoRefreshTimer || !configManager.getAutoRefresh()) {
            return;
        }

        const interval = configManager.getRefreshInterval() * 1000;
        autoRefreshTimer = setInterval(() => {
            if (!client) {
                return;
            }
            projectsProvider.refresh();
            myTasksProvider.refresh();
        }, interval);
    }

    async function pickWorkspace(placeHolder: string): Promise<WorkspaceProfile | undefined> {
        const workspaces = workspaceManager.list();
        if (workspaces.length === 0) {
            vscode.window.showInformationMessage(vscode.l10n.t('No OpenProject workspace is configured.'));
            return undefined;
        }

        const activeId = workspaceManager.getActive()?.id;
        const picked = await vscode.window.showQuickPick(
            workspaces.map(workspace => ({
                label: workspace.name,
                description: workspace.url,
                detail: workspace.id === activeId ? vscode.l10n.t('Active') : undefined,
                workspace
            })),
            { placeHolder, matchOnDescription: true, ignoreFocusOut: true }
        );
        return picked?.workspace;
    }

    context.subscriptions.push({
        dispose: () => {
            notificationService?.stopPolling();
            networkManager?.dispose();
            if (autoRefreshTimer) {
                clearInterval(autoRefreshTimer);
            }
            ActivitiesPanel.closeAll();
        }
    });

    projectsTreeView.description = projectsProvider.getViewDescription();
    myTasksTreeView.description = myTasksProvider.getViewDescription();
    context.subscriptions.push(
        projectsProvider.onDidChangeDescription(description => {
            projectsTreeView.description = description;
        }),
        myTasksProvider.onDidChangeDescription(description => {
            myTasksTreeView.description = description;
        }),
        listPreferences.onDidChange(kind => {
            if (kind === 'assignee') {
                vscode.commands.executeCommand('setContext', 'openproject:filterActive', listPreferences.isAssignedToMe());
            }
        })
    );

    // Register commands

    // Authenticate command
    const authenticateCommand = vscode.commands.registerCommand(
        'openproject.authenticate',
        async () => {
            const configured = await configManager.configureExtension();
            if (!configured) {
                return;
            }

            const active = workspaceManager.getActive();
            if (!active) {
                vscode.window.showErrorMessage(vscode.l10n.t('No OpenProject workspace is configured.'));
                return;
            }

            try {
                const result = await connectWorkspace(active);
                reportConnectResult(
                    result,
                    active,
                    vscode.l10n.t('Successfully connected to OpenProject!')
                );
            } catch (error) {
                vscode.window.showErrorMessage(
                    vscode.l10n.t('Failed to initialize OpenProject client: {0}', error instanceof Error ? error.message : String(error))
                );
            }
        }
    );

    const addWorkspaceCommand = vscode.commands.registerCommand(
        'openproject.addWorkspace',
        async () => {
            const name = await vscode.window.showInputBox({
                prompt: vscode.l10n.t('Workspace name'),
                placeHolder: vscode.l10n.t('e.g. Company, Personal'),
                ignoreFocusOut: true,
                validateInput: (value) => {
                    if (!value || value.trim() === '') {
                        return vscode.l10n.t('Name cannot be empty');
                    }
                    return null;
                }
            });
            if (!name) {
                return;
            }

            const configured = await configManager.configureExtension({ name, forceNew: true });
            if (!configured) {
                return;
            }

            const active = workspaceManager.getActive();
            if (!active) {
                return;
            }

            try {
                const result = await connectWorkspace(active);
                reportConnectResult(
                    result,
                    active,
                    vscode.l10n.t('Switched to workspace "{0}".', active.name)
                );
            } catch (error) {
                vscode.window.showErrorMessage(
                    vscode.l10n.t('Failed to initialize OpenProject client: {0}', error instanceof Error ? error.message : String(error))
                );
            }
        }
    );

    const switchWorkspaceCommand = vscode.commands.registerCommand(
        'openproject.switchWorkspace',
        async () => {
            const activeId = workspaceManager.getActive()?.id;
            const items: Array<vscode.QuickPickItem & { workspace?: WorkspaceProfile; action?: 'add' }> =
                workspaceManager.list().map(workspace => ({
                    label: workspace.name,
                    description: workspace.url,
                    detail: workspace.id === activeId ? vscode.l10n.t('Active') : undefined,
                    workspace
                }));
            items.push({
                label: `$(add) ${vscode.l10n.t('Add workspace...')}`,
                alwaysShow: true,
                action: 'add'
            });

            const picked = await vscode.window.showQuickPick(items, {
                placeHolder: vscode.l10n.t('Switch OpenProject workspace'),
                matchOnDescription: true,
                ignoreFocusOut: true
            });
            if (!picked) {
                return;
            }
            if (picked.action === 'add') {
                await vscode.commands.executeCommand('openproject.addWorkspace');
                return;
            }
            if (!picked.workspace || picked.workspace.id === activeId) {
                return;
            }

            await workspaceManager.setActive(picked.workspace.id);
            try {
                const result = await connectWorkspace(picked.workspace);
                reportConnectResult(
                    result,
                    picked.workspace,
                    vscode.l10n.t('Switched to workspace "{0}".', picked.workspace.name)
                );
            } catch (error) {
                vscode.window.showErrorMessage(
                    vscode.l10n.t('Failed to initialize OpenProject client: {0}', error instanceof Error ? error.message : String(error))
                );
            }
        }
    );

    const renameWorkspaceCommand = vscode.commands.registerCommand(
        'openproject.renameWorkspace',
        async () => {
            const workspaces = workspaceManager.list();
            if (workspaces.length === 0) {
                vscode.window.showInformationMessage(vscode.l10n.t('No OpenProject workspace is configured.'));
                return;
            }

            const target = workspaces.length === 1
                ? workspaces[0]
                : await pickWorkspace(vscode.l10n.t('Select a workspace to rename'));
            if (!target) {
                return;
            }

            const name = await vscode.window.showInputBox({
                prompt: vscode.l10n.t('New workspace name'),
                value: target.name,
                ignoreFocusOut: true,
                validateInput: (value) => {
                    if (!value || value.trim() === '') {
                        return vscode.l10n.t('Name cannot be empty');
                    }
                    return null;
                }
            });
            if (!name) {
                return;
            }

            await workspaceManager.rename(target.id, name);
            updateWorkspaceStatusBar();
            vscode.window.showInformationMessage(vscode.l10n.t('Workspace renamed to "{0}".', name.trim()));
        }
    );

    const removeWorkspaceCommand = vscode.commands.registerCommand(
        'openproject.removeWorkspace',
        async () => {
            const target = await pickWorkspace(vscode.l10n.t('Select a workspace to remove'));
            if (!target) {
                return;
            }

            const removeLabel = vscode.l10n.t('Remove');
            const confirmed = await vscode.window.showWarningMessage(
                vscode.l10n.t('Remove workspace "{0}"? Its API token will be deleted.', target.name),
                { modal: true },
                removeLabel
            );
            if (confirmed !== removeLabel) {
                return;
            }

            const wasActive = workspaceManager.getActive()?.id === target.id;
            await workspaceManager.remove(target.id);
            vscode.window.showInformationMessage(vscode.l10n.t('Workspace "{0}" removed.', target.name));

            if (!wasActive) {
                return;
            }

            const remaining = workspaceManager.list();
            if (remaining.length === 0) {
                teardownConnection();
                updateWorkspaceStatusBar();
                return;
            }

            await workspaceManager.setActive(remaining[0].id);
            try {
                const result = await connectWorkspace(remaining[0]);
                reportConnectResult(result, remaining[0]);
            } catch (error) {
                vscode.window.showErrorMessage(
                    vscode.l10n.t('Failed to initialize OpenProject client: {0}', error instanceof Error ? error.message : String(error))
                );
            }
        }
    );

    // Refresh command
    const refreshCommand = vscode.commands.registerCommand(
        'openproject.refresh',
        async () => {
            if (!client) {
                const configureLabel = vscode.l10n.t('Configure');
                const cancelLabel = vscode.l10n.t('Cancel');
                const configure = await vscode.window.showInformationMessage(
                    vscode.l10n.t('OpenProject is not configured. Would you like to configure it now?'),
                    configureLabel,
                    cancelLabel
                );

                if (configure === configureLabel) {
                    const configured = await configManager.configureExtension();
                    if (configured) {
                        const active = workspaceManager.getActive();
                        if (!active) {
                            vscode.window.showErrorMessage(vscode.l10n.t('No OpenProject workspace is configured.'));
                            return;
                        }

                        try {
                            const result = await connectWorkspace(active);
                            reportConnectResult(
                                result,
                                active,
                                vscode.l10n.t('✓ Successfully connected to OpenProject!')
                            );
                        } catch (error) {
                            vscode.window.showErrorMessage(
                                vscode.l10n.t('Error initializing client: {0}', error instanceof Error ? error.message : String(error))
                            );
                        }
                    }
                }
                return;
            }

            projectsProvider.refresh();
            myTasksProvider.refresh();
            vscode.window.showInformationMessage(vscode.l10n.t('OpenProject data refreshed'));
        }
    );

    // View activities command
    const viewActivitiesCommand = vscode.commands.registerCommand(
        'openproject.viewActivities',
        (itemOrWorkPackage: any) => {
            if (!client || !dataService) {
                vscode.window.showErrorMessage(vscode.l10n.t('OpenProject is not configured'));
                return;
            }

            // Handle both TreeItem (from context menu) and WorkPackage (from click)
            const workPackage = itemOrWorkPackage?.data || itemOrWorkPackage;
            if (!workPackage || !workPackage.id) {
                vscode.window.showErrorMessage(vscode.l10n.t('No work package selected.'));
                return;
            }

            ActivitiesPanel.createOrShow(
                context.extensionUri,
                dataService,
                workPackage.id,
                client.getInstanceUrl()
            );
        }
    );

    // Add comment command
    const addCommentCommand = vscode.commands.registerCommand(
        'openproject.addComment',
        async (itemOrWorkPackage: any) => {
            if (!client) {
                vscode.window.showErrorMessage(vscode.l10n.t('OpenProject is not configured'));
                return;
            }

            // Handle both TreeItem (from context menu) and WorkPackage (from click)
            const workPackage = itemOrWorkPackage?.data || itemOrWorkPackage;
            if (!workPackage || !workPackage.id) {
                vscode.window.showErrorMessage(vscode.l10n.t('No work package selected.'));
                return;
            }

            const comment = await vscode.window.showInputBox({
                prompt: vscode.l10n.t('Add comment to #{0}: {1}', workPackage.id, workPackage.subject),
                placeHolder: vscode.l10n.t('Enter your comment (Markdown supported)'),
                ignoreFocusOut: true
            });

            if (comment && comment.trim()) {
                try {
                    await client.addComment(workPackage.id, comment);
                    vscode.window.showInformationMessage(vscode.l10n.t('Comment added successfully!'));

                    // Refresh tree views
                    projectsProvider.refresh();
                    myTasksProvider.refresh();
                } catch (error) {
                    vscode.window.showErrorMessage(
                        vscode.l10n.t('Failed to add comment: {0}', error instanceof Error ? error.message : 'Unknown error')
                    );
                }
            }
        }
    );

    // Change status command
    const changeStatusCommand = vscode.commands.registerCommand(
        'openproject.changeStatus',
        async (itemOrWorkPackage: any) => {
            if (!client) {
                vscode.window.showErrorMessage(vscode.l10n.t('OpenProject is not configured'));
                return;
            }

            // Handle both TreeItem (from context menu) and WorkPackage (from click)
            const workPackage = itemOrWorkPackage?.data || itemOrWorkPackage;
            if (!workPackage || !workPackage.id) {
                vscode.window.showErrorMessage(vscode.l10n.t('No work package selected.'));
                return;
            }

            try {
                // Get fresh work package and all available statuses
                const [freshWP, allStatuses] = await Promise.all([
                    client.getWorkPackage(workPackage.id),
                    client.getStatuses()
                ]);

                // Create QuickPick items from all statuses
                const items = allStatuses.map((status: Status) => ({
                    label: status.name,
                    description: status.isClosed ? '(Closed)' : '(Open)',
                    statusId: status.id,
                    picked: status.id === freshWP._embedded?.status?.id
                }));

                const selected = await vscode.window.showQuickPick(items, {
                    placeHolder: vscode.l10n.t('Select new status for #{0}: {1}', workPackage.id, workPackage.subject)
                });

                if (selected) {
                    // Show progress while updating
                    await vscode.window.withProgress({
                        location: vscode.ProgressLocation.Notification,
                        title: vscode.l10n.t('Updating status...'),
                        cancellable: false
                    }, async () => {
                        if (!client) {
                            throw new Error(vscode.l10n.t('OpenProject client not initialized'));
                        }

                        try {
                            await client.updateWorkPackageStatus(
                                freshWP.id,
                                selected.statusId,
                                freshWP.lockVersion
                            );

                            vscode.window.showInformationMessage(
                                vscode.l10n.t('✓ Status updated to "{0}"', selected.label)
                            );

                            // Refresh tree views
                            projectsProvider.refresh();
                            myTasksProvider.refresh();
                        } catch (innerError: any) {
                            // Extract the actual error message from OpenProject API
                            const apiError = innerError.response?.data;
                            const errorMessage = apiError?._embedded?.errors?.[0]?.message ||
                                apiError?.message ||
                                innerError.message ||
                                'Unknown error';
                            throw new Error(errorMessage);
                        }
                    });
                }
            } catch (error: any) {
                // Show the actual error to the user
                const errorMsg = error.message || 'Unknown error occurred';
                vscode.window.showErrorMessage(
                    vscode.l10n.t('Failed to update status: {0}', errorMsg)
                );
            }
        }
    );

    // Open in browser command
    const openInBrowserCommand = vscode.commands.registerCommand(
        'openproject.openInBrowser',
        (workPackage: WorkPackage) => {
            if (!client) {
                vscode.window.showErrorMessage(vscode.l10n.t('OpenProject is not configured'));
                return;
            }

            const url = client.getWorkPackageUrl(workPackage.id);
            vscode.env.openExternal(vscode.Uri.parse(url));
        }
    );

    // Test notification command
    const testNotificationCommand = vscode.commands.registerCommand(
        'openproject.testNotification',
        async () => {
            if (!notificationService) {
                vscode.window.showErrorMessage(vscode.l10n.t('Notification service is not active'));
                return;
            }
            await notificationService.sendTestNotification();
        }
    );

    // Toggle My Tasks Filter command
    const toggleFilterCommand = vscode.commands.registerCommand(
        'openproject.toggleFilter',
        async () => {
            if (!client) {
                vscode.window.showErrorMessage(vscode.l10n.t('OpenProject is not configured'));
                return;
            }

            const isFiltered = await listPreferences.toggleAssignedToMe();
            vscode.commands.executeCommand('setContext', 'openproject:filterActive', isFiltered);

            if (isFiltered) {
                vscode.window.showInformationMessage(vscode.l10n.t('Showing only tasks assigned to you'));
            } else {
                vscode.window.showInformationMessage(vscode.l10n.t('Showing all tasks'));
            }
        }
    );

    // Status filter for both trees. Closed statuses start unchecked.
    const filterByStatusCommand = vscode.commands.registerCommand(
        'openproject.filterByStatus',
        async () => {
            if (!client) {
                vscode.window.showErrorMessage(vscode.l10n.t('OpenProject is not configured'));
                return;
            }

            try {
                const statuses = await client.getStatuses();
                const next = await promptForStatusFilter(statuses, listPreferences.getStatus());
                if (next) {
                    await listPreferences.setStatus(next);
                }
            } catch (error) {
                vscode.window.showErrorMessage(
                    vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error')
                );
            }
        }
    );

    // Load the next page only. The tree item passes the list to extend.
    const loadMoreCommand = vscode.commands.registerCommand(
        'openproject.loadMore',
        async (scope?: LoadMoreScope) => {
            if (!client || !scope) {
                return;
            }

            if (scope.kind === 'myTasks') {
                await myTasksProvider.loadMore();
                return;
            }

            await projectsProvider.loadMore(scope);
        }
    );

    // Copy to Commit Message command
    const copyToCommitCommand = vscode.commands.registerCommand(
        'openproject.copyToCommit',
        async (itemOrWorkPackage: any) => {
            const workPackage = itemOrWorkPackage?.data || itemOrWorkPackage;
            if (!workPackage || !workPackage.id) {
                vscode.window.showErrorMessage('No work package selected.');
                return;
            }

            try {
                const gitExtension = vscode.extensions.getExtension('vscode.git');
                if (!gitExtension) {
                    vscode.window.showErrorMessage(vscode.l10n.t('Git extension not found.'));
                    return;
                }

                const git = gitExtension.exports.getAPI(1);
                const repositories = git.repositories;
                if (!repositories || repositories.length === 0) {
                    vscode.window.showErrorMessage(vscode.l10n.t('No Git repositories found.'));
                    return;
                }

                // Use the first repository
                const repo = repositories[0];

                const format = configManager.getGitCommitMessageFormat();
                const typeName = workPackage._embedded?.type?.name || 'Task';
                const message = format
                    .replace('{id}', workPackage.id.toString())
                    .replace('{subject}', workPackage.subject)
                    .replace('{type}', typeName);

                // Append if there is already content, otherwise set
                if (repo.inputBox.value) {
                    // Check if already ends with newline
                    if (!repo.inputBox.value.endsWith('\n')) {
                        repo.inputBox.value += '\n';
                    }
                    repo.inputBox.value += message;
                } else {
                    repo.inputBox.value = message;
                }

                // Focus the SCM view
                await vscode.commands.executeCommand('workbench.view.scm');

            } catch (error) {
                vscode.window.showErrorMessage(vscode.l10n.t('Failed to copy to commit: {0}', String(error)));
            }
        }
    );

    // Initialize filter context from the persisted assignee toggle.
    vscode.commands.executeCommand('setContext', 'openproject:filterActive', listPreferences.isAssignedToMe());

    // Register all commands
    context.subscriptions.push(
        authenticateCommand,
        addWorkspaceCommand,
        switchWorkspaceCommand,
        renameWorkspaceCommand,
        removeWorkspaceCommand,
        refreshCommand,
        viewActivitiesCommand,
        addCommentCommand,
        changeStatusCommand,
        openInBrowserCommand,
        testNotificationCommand,
        toggleFilterCommand,
        filterByStatusCommand,
        loadMoreCommand,
        copyToCommitCommand
    );

    // Initialize asynchronously to allow command registration to complete first
    (async () => {
        try {
            await workspaceManager.migrateLegacyIfNeeded(configManager);
        } catch (error) {
            console.error('Failed to migrate OpenProject workspace', error);
        }
        updateWorkspaceStatusBar();

        const active = workspaceManager.getActive();
        const isConfigured = await configManager.isConfigured();
        if (isConfigured && active) {
            try {
                const result = await connectWorkspace(active);
                if (result === 'connected') {
                    startAutoRefresh();
                } else {
                    reportConnectResult(result, active, undefined, true);
                }
            } catch (error) {
                vscode.window.showErrorMessage(
                    vscode.l10n.t('Failed to initialize OpenProject client: {0}', error instanceof Error ? error.message : String(error))
                );
            }
            return;
        }

        const configuredNow = await configManager.promptConfiguration();
        if (!configuredNow) {
            return;
        }

        const created = workspaceManager.getActive();
        if (!created) {
            return;
        }

        try {
            const result = await connectWorkspace(created);
            if (result === 'connected') {
                vscode.window.showInformationMessage(vscode.l10n.t('Successfully connected to OpenProject!'));
                startAutoRefresh();
            } else {
                reportConnectResult(result, created, undefined, true);
            }
        } catch (error) {
            vscode.window.showErrorMessage(
                vscode.l10n.t('Failed to initialize OpenProject client: {0}', error instanceof Error ? error.message : String(error))
            );
        }
    })();
}

/**
 * Extension deactivation
 */
export function deactivate() {
    console.log('OpenProject extension deactivated');
    // Polling, the network check, and activity panels are disposed via context.subscriptions.
}
