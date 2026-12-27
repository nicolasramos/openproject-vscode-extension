import * as vscode from 'vscode';
import { Status, WorkPackageFilter } from '../api/types';

export type StatusFilterMode = 'open' | 'all' | 'ids';

/**
 * Status filter for work package lists.
 * `open` uses operator `o`. `all` sends no status filter.
 * `ids` uses operator `=` with the chosen status ids (a customized selection).
 */
export interface StatusFilterPreference {
    mode: StatusFilterMode;
    statusIds: number[];
}

interface StoredListFilters {
    assignedToMe: boolean;
    statusMode: StatusFilterMode;
    statusIds: number[];
}

const DEFAULT_STATUS: StatusFilterPreference = { mode: 'open', statusIds: [] };

/**
 * Assignee and status filters shared by the Projects and My Tasks trees.
 * Stored in globalState so the choice survives a restart.
 */
export class WorkPackageListPreferences {
    private static readonly STATE_KEY = 'openproject.listFilters';

    private assignedToMe: boolean;
    private status: StatusFilterPreference;

    private readonly _onDidChange = new vscode.EventEmitter<'assignee' | 'status'>();
    readonly onDidChange: vscode.Event<'assignee' | 'status'> = this._onDidChange.event;

    constructor(private readonly globalState: vscode.Memento) {
        const stored = globalState.get<Partial<StoredListFilters>>(WorkPackageListPreferences.STATE_KEY);
        this.assignedToMe = stored?.assignedToMe === true;
        this.status = normalizeStatus(stored);
    }

    isAssignedToMe(): boolean {
        return this.assignedToMe;
    }

    getStatus(): StatusFilterPreference {
        return this.status;
    }

    /** True when the user left the default open-status shortcut. */
    isStatusCustom(): boolean {
        return this.status.mode !== 'open';
    }

    async toggleAssignedToMe(): Promise<boolean> {
        this.assignedToMe = !this.assignedToMe;
        await this.persist();
        this._onDidChange.fire('assignee');
        return this.assignedToMe;
    }

    async setStatus(status: StatusFilterPreference): Promise<void> {
        this.status = {
            mode: status.mode,
            statusIds: status.mode === 'ids' ? [...status.statusIds] : []
        };
        await this.persist();
        this._onDidChange.fire('status');
    }

    describeProjects(loaded?: number, total?: number): string {
        const parts = [
            this.assignedToMe ? vscode.l10n.t('Assigned to me') : '',
            describeStatusFilter(this.status)
        ];
        return describeActiveFilter(parts, loaded, total);
    }

    describeMyTasks(loaded?: number, total?: number): string {
        return describeActiveFilter([
            vscode.l10n.t('Assigned to me'),
            describeStatusFilter(this.status)
        ], loaded, total);
    }

    private async persist(): Promise<void> {
        const stored: StoredListFilters = {
            assignedToMe: this.assignedToMe,
            statusMode: this.status.mode,
            statusIds: this.status.statusIds
        };
        await this.globalState.update(WorkPackageListPreferences.STATE_KEY, stored);
    }
}

/**
 * Filters combined with AND: project, assignee = me, and either open statuses or an id list.
 * `all` omits the status filter. Callers that want every status must still send the array
 * (an empty array means no filter) rather than dropping the query parameter.
 */
export function buildWorkPackageFilters(options: {
    projectId?: number;
    assigneeMe?: boolean;
    status: StatusFilterPreference;
}): WorkPackageFilter[] {
    const filters: WorkPackageFilter[] = [];

    if (options.projectId !== undefined) {
        filters.push({
            project: {
                operator: '=',
                values: [String(options.projectId)]
            }
        });
    }

    if (options.assigneeMe) {
        filters.push({
            assignee: {
                operator: '=',
                values: ['me']
            }
        });
    }

    if (options.status.mode === 'open') {
        filters.push({
            status: {
                operator: 'o',
                values: []
            }
        });
    } else if (options.status.mode === 'ids' && options.status.statusIds.length > 0) {
        filters.push({
            status: {
                operator: '=',
                values: options.status.statusIds.map(id => String(id))
            }
        });
    }

    return filters;
}

export function describeStatusFilter(status: StatusFilterPreference): string {
    if (status.mode === 'all') {
        return vscode.l10n.t('All statuses');
    }
    if (status.mode === 'ids') {
        return vscode.l10n.t('{0} statuses', status.statusIds.length);
    }
    return vscode.l10n.t('Open statuses');
}

export function describeActiveFilter(parts: string[], loaded?: number, total?: number): string {
    const filter = parts.filter(part => part.length > 0).join(' · ');
    if (loaded === undefined || total === undefined) {
        return filter;
    }
    return vscode.l10n.t('{0} · {1} of {2}', filter, loaded, total);
}

interface StatusQuickPickItem extends vscode.QuickPickItem {
    pickId: 'open' | 'all' | 'separator' | number;
}

/**
 * Multi-select status picker.
 * Closed statuses start unchecked. Choosing a set that is not exactly the open
 * statuses stores operator `=` with those ids. "Open only" and "All statuses" are presets.
 * Resolves undefined when the user dismisses the picker.
 */
export function promptForStatusFilter(
    statuses: Status[],
    current: StatusFilterPreference
): Promise<StatusFilterPreference | undefined> {
    const ordered = [...statuses].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

    const openItem: StatusQuickPickItem = {
        pickId: 'open',
        label: vscode.l10n.t('Open only'),
        description: vscode.l10n.t('Use the open status shortcut'),
        alwaysShow: true
    };
    const allItem: StatusQuickPickItem = {
        pickId: 'all',
        label: vscode.l10n.t('All statuses'),
        description: vscode.l10n.t('Do not filter by status'),
        alwaysShow: true
    };
    const separator: StatusQuickPickItem = {
        pickId: 'separator',
        label: vscode.l10n.t('Statuses'),
        kind: vscode.QuickPickItemKind.Separator
    };
    const statusItems: StatusQuickPickItem[] = ordered.map(status => ({
        pickId: status.id,
        label: status.name,
        description: status.isClosed ? vscode.l10n.t('Closed') : vscode.l10n.t('Open'),
        alwaysShow: false
    }));

    const initial = initialSelection(current, ordered, statusItems, allItem);

    return new Promise(resolve => {
        const pick = vscode.window.createQuickPick<StatusQuickPickItem>();
        pick.title = vscode.l10n.t('Filter by status');
        pick.placeholder = vscode.l10n.t('Select statuses. Closed statuses start unchecked.');
        pick.canSelectMany = true;
        pick.ignoreFocusOut = true;
        pick.matchOnDescription = true;
        pick.items = [openItem, allItem, separator, ...statusItems];
        pick.selectedItems = initial;

        let settled = false;
        let adjusting = false;
        let lastIds = new Set(initial.map(item => item.pickId));

        const finish = (value: StatusFilterPreference | undefined) => {
            if (settled) {
                return;
            }
            settled = true;
            resolve(value);
        };

        pick.onDidChangeSelection(items => {
            if (adjusting) {
                return;
            }

            const selected = items.filter(item => item.pickId !== 'separator');
            const now = new Set(selected.map(item => item.pickId));
            const added = [...now].filter(id => !lastIds.has(id));
            let next = selected;

            if (added.includes('open')) {
                next = [openItem];
            } else if (added.includes('all')) {
                next = [allItem, ...statusItems];
            } else if (now.has('open') && added.length > 0) {
                next = selected.filter(item => item.pickId !== 'open');
            } else if (now.has('all')) {
                const selectedCount = selected.filter(item => typeof item.pickId === 'number').length;
                if (selectedCount !== statusItems.length) {
                    next = selected.filter(item => item.pickId !== 'all');
                }
            }

            if (next.map(item => item.pickId).join(',') !== selected.map(item => item.pickId).join(',')) {
                adjusting = true;
                pick.selectedItems = next;
                adjusting = false;
            }
            lastIds = new Set(pick.selectedItems.map(item => item.pickId));
        });

        pick.onDidAccept(() => {
            const result = selectionToPreference(pick.selectedItems, ordered);
            if (result === 'empty') {
                vscode.window.showWarningMessage(
                    vscode.l10n.t('Select at least one status, or choose Open only.')
                );
                return;
            }
            finish(result);
            pick.hide();
        });

        pick.onDidHide(() => {
            finish(undefined);
            pick.dispose();
        });

        pick.show();
    });
}

function initialSelection(
    current: StatusFilterPreference,
    statuses: Status[],
    statusItems: StatusQuickPickItem[],
    allItem: StatusQuickPickItem
): StatusQuickPickItem[] {
    if (current.mode === 'all') {
        return [allItem, ...statusItems];
    }
    if (current.mode === 'ids') {
        const selected = new Set(current.statusIds);
        return statusItems.filter(item => typeof item.pickId === 'number' && selected.has(item.pickId));
    }
    const openIds = new Set(statuses.filter(status => !status.isClosed).map(status => status.id));
    return statusItems.filter(item => typeof item.pickId === 'number' && openIds.has(item.pickId));
}

function selectionToPreference(
    selected: readonly StatusQuickPickItem[],
    statuses: Status[]
): StatusFilterPreference | 'empty' {
    const ids = selected
        .map(item => item.pickId)
        .filter((id): id is number => typeof id === 'number');
    const choseOpen = selected.some(item => item.pickId === 'open');
    const choseAll = selected.some(item => item.pickId === 'all');

    if (choseOpen && ids.length === 0) {
        return { mode: 'open', statusIds: [] };
    }
    if (choseAll || (statuses.length > 0 && ids.length === statuses.length)) {
        return { mode: 'all', statusIds: [] };
    }
    if (ids.length === 0) {
        return 'empty';
    }

    const openIds = statuses.filter(status => !status.isClosed).map(status => status.id).sort((a, b) => a - b);
    const chosen = [...ids].sort((a, b) => a - b);
    const sameAsOpen = openIds.length === chosen.length && openIds.every((id, index) => id === chosen[index]);
    if (sameAsOpen) {
        return { mode: 'open', statusIds: [] };
    }
    return { mode: 'ids', statusIds: chosen };
}

function normalizeStatus(stored: Partial<StoredListFilters> | undefined): StatusFilterPreference {
    const rawIds = Array.isArray(stored?.statusIds) ? stored.statusIds : [];
    const statusIds = rawIds.filter(id => Number.isInteger(id) && id > 0);

    if (stored?.statusMode === 'all') {
        return { mode: 'all', statusIds: [] };
    }
    if (stored?.statusMode === 'ids' && statusIds.length > 0) {
        return { mode: 'ids', statusIds };
    }
    return { ...DEFAULT_STATUS };
}
