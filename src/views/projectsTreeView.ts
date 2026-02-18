import * as vscode from 'vscode';
import { WorkPackage, Project } from '../api/types';
import { OpenProjectClient } from '../api/client';

/**
 * Tree item types
 */
export type TreeItemType = 'project' | 'workPackage' | 'loading' | 'error';

/**
 * Custom tree item for OpenProject entities
 */
export class OpenProjectTreeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly itemType: TreeItemType,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly data?: Project | WorkPackage,
        public readonly command?: vscode.Command
    ) {
        super(label, collapsibleState);

        this.contextValue = itemType;
        this.tooltip = this.getTooltip();
        this.iconPath = this.getIcon();
        this.description = this.getDescription();
    }

    private getTooltip(): string {
        if (this.itemType === 'project' && this.data) {
            const project = this.data as Project;
            return vscode.l10n.t('Project: {0}\nIdentifier: {1}', project.name, project.identifier);
        }

        if (this.itemType === 'workPackage' && this.data) {
            const wp = this.data as WorkPackage;
            const status = wp._embedded?.status?.name || vscode.l10n.t('Unknown');
            const type = wp._embedded?.type?.name || vscode.l10n.t('Task');
            return vscode.l10n.t('{0} #{1}\nStatus: {2}\n\n{3}', type, wp.id, status, wp.subject);
        }

        return this.label;
    }

    private getIcon(): vscode.ThemeIcon {
        switch (this.itemType) {
            case 'project':
                return new vscode.ThemeIcon('project');
            case 'workPackage': {
                const wp = this.data as WorkPackage;
                const isClosed = wp._embedded?.status?.isClosed;
                return isClosed
                    ? new vscode.ThemeIcon('check', new vscode.ThemeColor('testing.iconPassed'))
                    : new vscode.ThemeIcon('circle-outline', new vscode.ThemeColor('testing.iconQueued'));
            }
            case 'loading':
                return new vscode.ThemeIcon('loading~spin');
            case 'error':
                return new vscode.ThemeIcon('error');
            default:
                return new vscode.ThemeIcon('circle-outline');
        }
    }

    private getDescription(): string | undefined {
        if (this.itemType === 'workPackage' && this.data) {
            const wp = this.data as WorkPackage;
            return `#${wp.id} - ${wp._embedded?.status?.name || ''}`;
        }
        return undefined;
    }
}

/**
 * Tree Data Provider for Projects view
 */
export class ProjectsTreeDataProvider implements vscode.TreeDataProvider<OpenProjectTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<OpenProjectTreeItem | undefined | null> =
        new vscode.EventEmitter<OpenProjectTreeItem | undefined | null>();
    readonly onDidChangeTreeData: vscode.Event<OpenProjectTreeItem | undefined | null> =
        this._onDidChangeTreeData.event;

    private projects: Project[] = [];
    private workPackagesByProject: Map<number, WorkPackage[]> = new Map();
    private filterMyTasks: boolean = false;

    constructor(private client: OpenProjectClient | null) { }

    /**
     * Toggle "Assigned to me" filter
     */
    toggleFilter(): boolean {
        this.filterMyTasks = !this.filterMyTasks;
        // Clear filtered cache and refresh
        this.workPackagesByProject.clear();
        this._onDidChangeTreeData.fire(undefined);
        return this.filterMyTasks;
    }

    /**
     * Get current filter state
     */
    isFiltered(): boolean {
        return this.filterMyTasks;
    }

    /**
     * Update the API client
     */
    setClient(client: OpenProjectClient | null): void {
        this.client = client;
        this.refresh();
    }

    /**
     * Refresh the tree view
     */
    refresh(): void {
        this.projects = [];
        this.workPackagesByProject.clear();
        this._onDidChangeTreeData.fire(undefined);
    }

    /**
     * Get tree item
     */
    getTreeItem(element: OpenProjectTreeItem): vscode.TreeItem {
        return element;
    }

    /**
     * Get children of a tree item
     */
    async getChildren(element?: OpenProjectTreeItem): Promise<OpenProjectTreeItem[]> {
        if (!this.client) {
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Not configured. Click to configure.'),
                    'error',
                    vscode.TreeItemCollapsibleState.None,
                    undefined,
                    {
                        command: 'openproject.authenticate',
                        title: vscode.l10n.t('Configure OpenProject')
                    }
                )
            ];
        }

        try {
            // Root level: show projects
            if (!element) {
                if (this.projects.length === 0) {
                    this.projects = await this.client.getProjects();
                }

                if (this.projects.length === 0) {
                    return [
                        new OpenProjectTreeItem(
                            vscode.l10n.t('No projects found'),
                            'error',
                            vscode.TreeItemCollapsibleState.None
                        )
                    ];
                }

                return this.projects.map(project =>
                    new OpenProjectTreeItem(
                        project.name,
                        'project',
                        vscode.TreeItemCollapsibleState.Collapsed,
                        project
                    )
                );
            }

            // Project level: show work packages
            if (element.itemType === 'project' && element.data) {
                const project = element.data as Project;

                // Check cache first
                if (!this.workPackagesByProject.has(project.id)) {
                    const workPackages = await this.client.getProjectWorkPackages(project.id, this.filterMyTasks);
                    this.workPackagesByProject.set(project.id, workPackages);
                }

                const workPackages = this.workPackagesByProject.get(project.id) || [];

                if (workPackages.length === 0) {
                    return [
                        new OpenProjectTreeItem(
                            this.filterMyTasks ? vscode.l10n.t('No tasks assigned to you') : vscode.l10n.t('No work packages'),
                            'error',
                            vscode.TreeItemCollapsibleState.None
                        )
                    ];
                }

                return workPackages.map(wp =>
                    new OpenProjectTreeItem(
                        wp.subject,
                        'workPackage',
                        vscode.TreeItemCollapsibleState.None,
                        wp,
                        {
                            command: 'openproject.viewActivities',
                            title: vscode.l10n.t('View Activities'),
                            arguments: [wp]
                        }
                    )
                );
            }

            return [];
        } catch (error) {
            console.error('Error loading tree data:', error);
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error'),
                    'error',
                    vscode.TreeItemCollapsibleState.None
                )
            ];
        }
    }
}

/**
 * Tree Data Provider for My Tasks view
 */
export class MyTasksTreeDataProvider implements vscode.TreeDataProvider<OpenProjectTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<OpenProjectTreeItem | undefined | null> =
        new vscode.EventEmitter<OpenProjectTreeItem | undefined | null>();
    readonly onDidChangeTreeData: vscode.Event<OpenProjectTreeItem | undefined | null> =
        this._onDidChangeTreeData.event;

    private workPackages: WorkPackage[] = [];

    constructor(private client: OpenProjectClient | null) { }

    /**
     * Update the API client
     */
    setClient(client: OpenProjectClient | null): void {
        this.client = client;
        this.refresh();
    }

    /**
     * Refresh the tree view
     */
    refresh(): void {
        this.workPackages = [];
        this._onDidChangeTreeData.fire(undefined);
    }

    /**
     * Get tree item
     */
    getTreeItem(element: OpenProjectTreeItem): vscode.TreeItem {
        return element;
    }

    /**
     * Get children of a tree item
     */
    async getChildren(element?: OpenProjectTreeItem): Promise<OpenProjectTreeItem[]> {
        if (!this.client) {
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Not configured. Click to configure.'),
                    'error',
                    vscode.TreeItemCollapsibleState.None,
                    undefined,
                    {
                        command: 'openproject.authenticate',
                        title: vscode.l10n.t('Configure OpenProject')
                    }
                )
            ];
        }

        // Only show root level items (my work packages)
        if (element) {
            return [];
        }

        try {
            if (this.workPackages.length === 0) {
                this.workPackages = await this.client.getMyWorkPackages();
            }

            if (this.workPackages.length === 0) {
                return [
                    new OpenProjectTreeItem(
                        vscode.l10n.t('No tasks assigned to you'),
                        'error',
                        vscode.TreeItemCollapsibleState.None
                    )
                ];
            }

            return this.workPackages.map(wp =>
                new OpenProjectTreeItem(
                    wp.subject,
                    'workPackage',
                    vscode.TreeItemCollapsibleState.None,
                    wp,
                    {
                        command: 'openproject.viewActivities',
                        title: vscode.l10n.t('View Activities'),
                        arguments: [wp]
                    }
                )
            );
        } catch (error) {
            console.error('Error loading my tasks:', error);
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error'),
                    'error',
                    vscode.TreeItemCollapsibleState.None
                )
            ];
        }
    }
}
