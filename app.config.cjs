module.exports = ({ config }) => {
  if (process.env.EXPENSE_QA_APK !== '1') return config;
  return {
    ...config,
    name: 'Expense Ledger Test',
    scheme: 'expenseledger-test',
    android: { ...config.android, package: 'in.expenseledger.household.qa' },
  };
};
