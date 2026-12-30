import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import styles from './SettingsPage.module.scss';
import { generateClient } from 'aws-amplify/api';
import { useAuthenticator } from '@aws-amplify/ui-react';
import { readError } from '../../lib/graphqlError';
import { MIN_TABLE_COUNT, validateTableCount } from '../../lib/tables';

const client = generateClient();

const fetchTables = async () => {
	const query = /* GraphQL */ `
		query GetRestaurantTables {
			getRestaurant {
				id
				subscriptionPlan
				tableLimit
				tableCount
			}
		}
	`;
	const resp = await client.graphql({ query });
	return resp?.data?.getRestaurant || null;
};

const saveTableCount = async (tableCount) => {
	const resp = await client.graphql({
		query: /* GraphQL */ `
			mutation UpdateTableCount($input: RestaurantInfoInput!) {
				updateRestaurantInfo(input: $input) {
					id
					tableCount
				}
			}
		`,
		variables: { input: { tableCount } },
	});
	return resp?.data?.updateRestaurantInfo?.tableCount;
};

/**
 * Settings > Tables: the number of tables the waiter app draws. FREE always has 8 (shown with
 * an Upgrade link); a PRO owner types their own number, from 8 up to the plan's tableLimit.
 */
const TablesPage = () => {
	const [restaurant, setRestaurant] = useState(null); // { subscriptionPlan, tableLimit, tableCount }
	const [value, setValue] = useState('');
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [message, setMessage] = useState(null); // { text, isError }
	const { authStatus } = useAuthenticator(context => [context.authStatus]);
	const isAuthenticated = authStatus === 'authenticated';

	useEffect(() => {
		if (!isAuthenticated) return;
		const load = async () => {
			setLoading(true);
			try {
				const loaded = await fetchTables();
				setRestaurant(loaded);
				setValue(String(loaded?.tableCount ?? ''));
			} catch (e) {
				setMessage({ text: `Couldn't load tables: ${readError(e).message}`, isError: true });
			}
			setLoading(false);
		};
		load();
	}, [isAuthenticated]);

	const handleSubmit = async (e) => {
		e.preventDefault();
		const problem = validateTableCount(value, restaurant.tableLimit);
		if (problem) {
			setMessage({ text: problem, isError: true });
			return;
		}
		setSaving(true);
		setMessage(null);
		try {
			const saved = await saveTableCount(Number(value));
			setRestaurant((r) => ({ ...r, tableCount: saved }));
			setValue(String(saved));
			setMessage({ text: `Saved. The waiter app shows ${saved} tables.`, isError: false });
		} catch (err) {
			setMessage({ text: readError(err).message, isError: true });
		} finally {
			setSaving(false);
		}
	};

	const isPro = restaurant?.subscriptionPlan === 'PRO';

	return (
		<div className={styles.container}>
			<section aria-labelledby="tables-heading">
				<h1 id="tables-heading">Tables</h1>

				{loading && <p>Loading...</p>}

				{!loading && restaurant && (
					<>
						<p className={styles.hint}>
							How many tables your restaurant has. Waiters see them in the app as Table 1 to Table {restaurant.tableCount}.
						</p>

						{isPro ? (
							<form onSubmit={handleSubmit} className={styles.form} noValidate>
								<div className={styles.field}>
									<label htmlFor="tableCount">Number of tables</label>
									<input
										id="tableCount"
										name="tableCount"
										type="text"
										inputMode="numeric"
										autoComplete="off"
										className={styles.portInput}
										value={value}
										onChange={(e) => setValue(e.target.value)}
									/>
									<span className={styles.fieldHint}>
										At least {MIN_TABLE_COUNT}. You can't go below a table that still has open orders.
									</span>
								</div>
								<button type="submit" disabled={saving} className={styles.saveButton}>
									{saving ? 'Saving...' : 'Save'}
								</button>
							</form>
						) : (
							<p className={styles.planNote}>
								<strong>{restaurant.tableCount} tables</strong> · FREE plan.{' '}
								<Link to="/restaurant/subscriptionplan">Upgrade to PRO</Link> to set your own number.
							</p>
						)}
					</>
				)}

				{message && (
					<div className={message.isError ? styles.errorMsg : styles.successMsg} role={message.isError ? 'alert' : 'status'}>
						{message.text}
					</div>
				)}
			</section>
		</div>
	);
};

export default TablesPage;
