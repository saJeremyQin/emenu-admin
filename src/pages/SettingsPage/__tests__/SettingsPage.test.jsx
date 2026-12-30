import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import React from 'react';
import SettingsPage from '../SettingsPage';
import { validatePrinterForm } from '../../../lib/printer';
import { validateTableCount } from '../../../lib/tables';

const mockClient = vi.hoisted(() => ({ graphql: vi.fn() }));

vi.mock('aws-amplify/api', () => ({
  generateClient: () => mockClient,
}));

vi.mock('@aws-amplify/ui-react', () => ({
  useAuthenticator: () => ({ authStatus: 'authenticated' }),
}));

// Amplify rejects GraphQL errors with this shape, not an Error.
const gqlError = (message) => ({ data: null, errors: [{ message }] });

const queryName = (call) => call[0].query.match(/(query|mutation) (\w+)/)[2];

const FREE = { subscriptionPlan: 'FREE', tableLimit: 8, tableCount: 8 };
const PRO = { subscriptionPlan: 'PRO', tableLimit: 999, tableCount: 20 };

const loaded = (printer, plan = FREE) => ({ data: { getRestaurant: { id: 'r1', ...plan, printer } } });
const saved = (printer) => ({ data: { updatePrinterSettings: { id: 'r1', printer } } });

const DEFAULTS = { host: null, port: 9100, paperWidth: 80 };

const renderPage = () => render(<MemoryRouter><SettingsPage /></MemoryRouter>);

const renderLoaded = async (printer = DEFAULTS, plan = FREE) => {
  mockClient.graphql.mockResolvedValueOnce(loaded(printer, plan));
  renderPage();
  return screen.findByLabelText('Printer IP address');
};

const tablesCard = () => within(screen.getByRole('region', { name: 'Tables' }));

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.graphql = vi.fn();
  });

  it('shows the defaults for a restaurant without a printer', async () => {
    const host = await renderLoaded();
    expect(host).toHaveValue('');
    expect(screen.getByLabelText('Port')).toHaveValue('9100');
    expect(screen.getByLabelText('80 mm')).toBeChecked();
  });

  it('shows the saved settings', async () => {
    const host = await renderLoaded({ host: '192.168.1.50', port: 9101, paperWidth: 58 });
    expect(host).toHaveValue('192.168.1.50');
    expect(screen.getByLabelText('Port')).toHaveValue('9101');
    expect(screen.getByLabelText('58 mm')).toBeChecked();
  });

  it('saves the printer and shows a confirmation', async () => {
    const user = userEvent.setup();
    const host = await renderLoaded();
    mockClient.graphql.mockResolvedValueOnce(saved({ host: '192.168.1.50', port: 9100, paperWidth: 58 }));

    await user.type(host, ' 192.168.1.50 ');
    await user.click(screen.getByLabelText('58 mm'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Printer settings saved.');
    const call = mockClient.graphql.mock.calls[1];
    expect(queryName(call)).toBe('UpdatePrinterSettings');
    expect(call[0].variables.input).toEqual({ host: '192.168.1.50', port: 9100, paperWidth: 58 });
  });

  it('sends host null when the IP is cleared', async () => {
    const user = userEvent.setup();
    const host = await renderLoaded({ host: '192.168.1.50', port: 9100, paperWidth: 80 });
    mockClient.graphql.mockResolvedValueOnce(saved(DEFAULTS));

    await user.clear(host);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('status')).toHaveTextContent('No printer is set');
    expect(mockClient.graphql.mock.calls[1][0].variables.input.host).toBeNull();
  });

  it('refuses a bad IP without calling the backend', async () => {
    const user = userEvent.setup();
    const host = await renderLoaded();

    await user.type(host, 'printer.local');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('IPv4 address');
    expect(mockClient.graphql).toHaveBeenCalledTimes(1); // only the load
  });

  it('shows the backend error without its code', async () => {
    const user = userEvent.setup();
    const host = await renderLoaded();
    mockClient.graphql.mockRejectedValueOnce(gqlError('PERMISSION_DENIED: Required role: boss, but you are: waiter'));

    await user.type(host, '192.168.1.50');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Required role: boss, but you are: waiter');
  });

  it('shows an error when loading fails', async () => {
    mockClient.graphql.mockRejectedValueOnce(gqlError('Network down'));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load settings: Network down");
  });
});

describe('SettingsPage tables', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.graphql = vi.fn();
  });

  it('shows 8 fixed tables and an Upgrade link on FREE', async () => {
    await renderLoaded();
    const card = tablesCard();
    expect(card.getByText(/8 tables/)).toBeInTheDocument();
    expect(card.getByRole('link', { name: 'Upgrade to PRO' })).toHaveAttribute('href', '/restaurant/subscriptionplan');
    expect(card.queryByLabelText('Number of tables')).not.toBeInTheDocument();
  });

  it('shows the number of tables on PRO', async () => {
    await renderLoaded(DEFAULTS, PRO);
    expect(tablesCard().getByLabelText('Number of tables')).toHaveValue('20');
  });

  it('saves a new number of tables on PRO', async () => {
    const user = userEvent.setup();
    await renderLoaded(DEFAULTS, PRO);
    mockClient.graphql.mockResolvedValueOnce({ data: { updateRestaurantInfo: { id: 'r1', tableCount: 12 } } });

    const card = tablesCard();
    await user.clear(card.getByLabelText('Number of tables'));
    await user.type(card.getByLabelText('Number of tables'), '12');
    await user.click(card.getByRole('button', { name: 'Save' }));

    expect(await card.findByRole('status')).toHaveTextContent('The waiter app shows 12 tables.');
    expect(card.getByText(/Table 1 to Table 12\./)).toBeInTheDocument();
    const call = mockClient.graphql.mock.calls[1];
    expect(queryName(call)).toBe('UpdateTableCount');
    expect(call[0].variables.input).toEqual({ tableCount: 12 });
  });

  it('refuses fewer than 8 tables without calling the backend', async () => {
    const user = userEvent.setup();
    await renderLoaded(DEFAULTS, PRO);

    const card = tablesCard();
    await user.clear(card.getByLabelText('Number of tables'));
    await user.type(card.getByLabelText('Number of tables'), '5');
    await user.click(card.getByRole('button', { name: 'Save' }));

    expect(await card.findByRole('alert')).toHaveTextContent('from 8 to 999');
    expect(mockClient.graphql).toHaveBeenCalledTimes(1); // only the load
  });

  it('shows the backend error when a table still has open orders', async () => {
    const user = userEvent.setup();
    await renderLoaded(DEFAULTS, PRO);
    mockClient.graphql.mockRejectedValueOnce(gqlError('Table 12 still has open orders. Close it before reducing to 10 tables.'));

    const card = tablesCard();
    await user.clear(card.getByLabelText('Number of tables'));
    await user.type(card.getByLabelText('Number of tables'), '10');
    await user.click(card.getByRole('button', { name: 'Save' }));

    expect(await card.findByRole('alert')).toHaveTextContent('Table 12 still has open orders');
  });
});

describe('validateTableCount', () => {
  it('accepts 8 up to the limit', () => {
    expect(validateTableCount('8', 999)).toBeNull();
    expect(validateTableCount(' 999 ', 999)).toBeNull();
  });

  it.each(['7', '1000', '12.5', 'ten', ''])('refuses "%s"', (value) => {
    expect(validateTableCount(value, 999)).toMatch(/from 8 to 999/);
  });
});

describe('validatePrinterForm', () => {
  const valid = { host: '192.168.1.50', port: '9100' };

  it('accepts a valid IPv4 address, or no address', () => {
    expect(validatePrinterForm(valid)).toBeNull();
    expect(validatePrinterForm({ ...valid, host: '  ' })).toBeNull();
  });

  it.each(['192.168.1', '192.168.1.256', '192.168.001.050', 'printer.local'])('refuses host %s', (host) => {
    expect(validatePrinterForm({ ...valid, host })).toMatch(/IPv4/);
  });

  it.each(['0', '65536', '91.5', 'abc', ''])('refuses port "%s"', (port) => {
    expect(validatePrinterForm({ ...valid, port })).toMatch(/port/);
  });
});
