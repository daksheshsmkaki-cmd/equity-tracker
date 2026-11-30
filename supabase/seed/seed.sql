-- Reference data shared by all workspaces. Company rows for fictional SYN.* tickers are flagged is_fictional.
insert into public.financial_metrics (id, label, statement, unit, xbrl_concepts) values
  ('revenue', 'Revenue', 'income', 'USD', array['Revenues','RevenueFromContractWithCustomerExcludingAssessedTax']),
  ('labor_expense', 'Salaries & benefits', 'income', 'USD', array['LaborAndRelatedExpense']),
  ('d_and_a', 'Depreciation & amortization', 'income', 'USD', array['DepreciationDepletionAndAmortization','DepreciationAndAmortization']),
  ('interest_expense', 'Interest expense', 'income', 'USD', array['InterestExpense']),
  ('pretax_income', 'Pretax income', 'income', 'USD', array['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest']),
  ('net_income', 'Net income', 'income', 'USD', array['NetIncomeLoss']),
  ('eps_diluted', 'Diluted EPS', 'income', 'USD/shares', array['EarningsPerShareDiluted']),
  ('cash', 'Cash & equivalents', 'balance', 'USD', array['CashAndCashEquivalentsAtCarryingValue']),
  ('long_term_debt', 'Long-term debt', 'balance', 'USD', array['LongTermDebt','LongTermDebtNoncurrent']),
  ('cfo', 'Cash flow from operations', 'cashflow', 'USD', array['NetCashProvidedByUsedInOperatingActivities']),
  ('capex', 'Capital expenditures', 'cashflow', 'USD', array['PaymentsToAcquirePropertyPlantAndEquipment']),
  ('ebitda_margin_derived', 'EBITDA margin (pretax + interest + D&A)', 'derived', '%', '{}'),
  ('labor_pct_revenue', 'Salaries & benefits % revenue', 'derived', '%', '{}'),
  ('revenue_growth_yoy', 'Revenue growth YoY', 'derived', '%', '{}')
on conflict (id) do nothing;

insert into public.companies (ticker, name, cik, sector, industry, fiscal_year_end, is_fictional) values
  ('HCA', 'HCA Healthcare, Inc.', 860730, 'Healthcare', 'Hospitals', '1231', false),
  ('UHS', 'Universal Health Services, Inc.', 352915, 'Healthcare', 'Hospitals', '1231', false),
  ('THC', 'Tenet Healthcare Corporation', 70318, 'Healthcare', 'Hospitals', '1231', false),
  ('CYH', 'Community Health Systems, Inc.', 1108109, 'Healthcare', 'Hospitals', '1231', false),
  ('SYN.MHP', 'Meridian Health Partners, Inc. (fictional)', null, 'Healthcare', 'Healthcare Facilities', '1231', true)
on conflict (ticker) do nothing;
