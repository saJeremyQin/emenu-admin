import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import React from 'react';
import TablesPage from '../TablesPage';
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

const renderLoaded = async (plan) => {
  mockClient.graphql.mockResolvedValueOnce({ data: { getRestaurant: { id: 'r1', ...plan } } });
  render(<MemoryRouter><TablesPage /></MemoryRouter>);
  return screen.findByText(/How many tables your restaurant has/);
};

const typeCount = async (user, count) => {
  const input = screen.getByLabelText('Number of tables');
  await user.clear(input);
  await user.type(input, count);
  await user.click(screen.getByRole('button', { name: 'Save' }));
};

describe('TablesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.graphql = vi.fn();
  });

  it('shows 8 fixed tables and an Upgrade link on FREE', async () => {
    const hint = await renderLoaded(FREE);
    expect(hint).toHaveTextContent('Table 1 to Table 8.');
    expect(screen.getByText(/8 tables/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upgrade to PRO' })).toHaveAttribute('href', '/restaurant/subscriptionplan');
    expect(screen.queryByLabelText('Number of tables')).not.toBeInTheDocument();
  });

  it('shows the number of tables on PRO', async () => {
    await renderLoaded(PRO);
    expect(screen.getByLabelText('Number of tables')).toHaveValue('20');
  });

  it('saves a new number of tables on PRO', async () => {
    const user = userEvent.setup();
    await renderLoaded(PRO);
    mockClient.graphql.mockResolvedValueOnce({ data: { updateRestaurantInfo: { id: 'r1', tableCount: 12 } } });

    await typeCount(user, '12');

    expect(await screen.findByRole('status')).toHaveTextContent('The waiter app shows 12 tables.');
    expect(screen.getByText(/Table 1 to Table 12\./)).toBeInTheDocument();
    const call = mockClient.graphql.mock.calls[1];
    expect(queryName(call)).toBe('UpdateTableCount');
    expect(call[0].variables.input).toEqual({ tableCount: 12 });
  });

  it('refuses fewer than 8 tables without calling the backend', async () => {
    const user = userEvent.setup();
    await renderLoaded(PRO);

    await typeCount(user, '5');

    expect(await screen.findByRole('alert')).toHaveTextContent('from 8 to 999');
    expect(mockClient.graphql).toHaveBeenCalledTimes(1); // only the load
  });

  it('shows the backend error when a table still has open orders', async () => {
    const user = userEvent.setup();
    await renderLoaded(PRO);
    mockClient.graphql.mockRejectedValueOnce(gqlError('Table 12 still has open orders. Close it before reducing to 10 tables.'));

    await typeCount(user, '10');

    expect(await screen.findByRole('alert')).toHaveTextContent('Table 12 still has open orders');
  });

  it('shows an error when loading fails', async () => {
    mockClient.graphql.mockRejectedValueOnce(gqlError('Network down'));
    render(<MemoryRouter><TablesPage /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load tables: Network down");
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
