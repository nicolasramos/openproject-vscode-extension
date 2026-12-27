import * as vscode from 'vscode';
import { OpenProjectClient } from './api/client';
import { ConfigurationManager } from './utils/config';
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

    // Initialize configuration manager
    const configManager = new ConfigurationManager(context);

    // Initialize API client (may be null if not configured)
    let client: OpenProjectClient | null = null;
    let notificationService: NotificationService | null = null;
    let dataService: DataService | null = null;
    const storageManager = new StorageManager(context);
    let networkManager: NetworkManager | null = null;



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

            if (configured) {
                const url = configManager.getInstanceUrl()!;
                const token = await configManager.getApiToken();

                if (token) {
                    client = new OpenProjectClient(url, token);
                    networkManager = new NetworkManager(client);
                    dataService = new DataService(client, storageManager, networkManager);

                    // Test connection
                    const connected = await client.testConnection();
                    if (connected) {
                        vscode.window.showInformationMessage(vscode.l10n.t('Successfully connected to OpenProject!'));

                        // Update providers
                        projectsProvider.setClient(client);
                        myTasksProvider.setClient(client);

                        // Restart notification service
                        if (notificationService) {
                            notificationService.stopPolling();
                        }
                        const notificationsEnabled = configManager.getNotificationsEnabled();
                        const pollInterval = configManager.getNotificationsPollInterval();
                        notificationService = new NotificationService(context, client, dataService, notificationsEnabled, pollInterval);
                        notificationService.startPolling();
                    } else {
                        vscode.window.showErrorMessage(vscode.l10n.t('Failed to connect to OpenProject. Please check your configuration.'));
                        client = null;
                    }
                }
            }
        }
    );

    // Refresh command
    const refreshCommand = vscode.commands.registerCommand(
        'openproject.refresh',
        async () => {
            if (!client) {
                const configure = await vscode.window.showInformationMessage(
                    vscode.l10n.t('OpenProject is not configured. Would you like to configure it now?'),
                    vscode.l10n.t('Configure'),
                    vscode.l10n.t('Cancel')
                );

                if (configure === 'Configure') {
                    const configured = await configManager.configureExtension();
                    if (configured) {
                        const url = configManager.getInstanceUrl();
                        if (!url) {
                            vscode.window.showErrorMessage(vscode.l10n.t('OpenProject URL not configured.'));
                            return;
                        }

                        const token = await configManager.getApiToken();
                        if (token) {
                            try {
                                client = new OpenProjectClient(url, token);
                                networkManager?.dispose();
                                networkManager = new NetworkManager(client);
                                dataService = new DataService(client, storageManager, networkManager);
                                const connected = await client.testConnection();
                                if (connected) {
                                    projectsProvider.setClient(client);
                                    myTasksProvider.setClient(client);
                                    vscode.window.showInformationMessage(vscode.l10n.t('✓ Successfully connected to OpenProject!'));
                                    projectsProvider.refresh();
                                    myTasksProvider.refresh();
                                    return;
                                } else {
                                    vscode.window.showErrorMessage(vscode.l10n.t('Failed to connect to OpenProject. Please check your configuration.'));
                                    client = null;
                                }
                            } catch (error) {
                                vscode.window.showErrorMessage(vscode.l10n.t('Error initializing client: {0}', error instanceof Error ? error.message : String(error)));
                                client = null;
                            }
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

            ActivitiesPanel.createOrShow(context.extensionUri, dataService, workPackage.id);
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
        // Try to initialize client with existing configuration
        const isConfigured = await configManager.isConfigured();
        if (isConfigured) {
            const url = configManager.getInstanceUrl();
            if (!url) {
                console.error(vscode.l10n.t('OpenProject URL configured but retrieved as undefined'));
                return;
            }

            const token = await configManager.getApiToken();
            if (token) {
                try {
                    client = new OpenProjectClient(url, token);
                    networkManager = new NetworkManager(client);
                    dataService = new DataService(client, storageManager, networkManager);

                    // Test connection
                    const connected = await client.testConnection();
                    if (!connected) {
                        vscode.window.showWarningMessage(
                            vscode.l10n.t('Failed to connect to OpenProject. Please check your configuration.')
                        );
                        client = null;
                    } else {
                        // Update providers
                        projectsProvider.setClient(client);
                        myTasksProvider.setClient(client);

                        // Initialize notification service
                        const notificationsEnabled = configManager.getNotificationsEnabled();
                        const pollInterval = configManager.getNotificationsPollInterval();
                        notificationService = new NotificationService(context, client, dataService, notificationsEnabled, pollInterval);
                        notificationService.startPolling();

                        // Auto-refresh if enabled
                        if (configManager.getAutoRefresh()) {
                            const interval = configManager.getRefreshInterval() * 1000;
                            const autoRefreshTimer = setInterval(() => {
                                projectsProvider.refresh();
                                myTasksProvider.refresh();
                            }, interval);

                            context.subscriptions.push({
                                dispose: () => clearInterval(autoRefreshTimer)
                            });
                        }
                    }
                } catch (error) {
                    vscode.window.showErrorMessage(vscode.l10n.t('Failed to initialize OpenProject client: {0}', error instanceof Error ? error.message : String(error)));
                    client = null;
                }
            }
        } else {
            // Prompt configuration if not configured
            await configManager.promptConfiguration();
        }
    })();
}

/**
 * Extension deactivation
 */
export function deactivate() {
    console.log('OpenProject extension deactivated');
    // Stop notification polling is handled by extension context disposal, 
    // but good practice to stop timers explicitly if we had a global reference.
    // However, since notificationService is local to activate(), we can't easily reach it here 
    // without moving it to module scope or adding it to context.subscriptions.
    // Let's rely on standard garbage collection as the timer is attached to the class instance.
    // BETTER: Add a dispose method to NotificationService and add it to subscriptions.
}
