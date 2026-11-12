const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

// Get tax estimation
router.get('/estimate', async (req, res) => {
    const userId = req.user.id;
    const { year } = req.query;

    // Default to current year if not specified
    const currentYear = new Date().getFullYear();
    const targetYear = year ? parseInt(year) : currentYear;

    // Calculate start and end dates for the year
    const startDate = `${targetYear}-01-01`;
    const endDate = `${targetYear}-12-31`;

    const cacheKey = cacheService.generateKey('tax-estimate', { userId, targetYear });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        // 1. Fetch Income (Paid Payments)
        // Using paid_date for cash basis accounting
        const { data: payments, error: paymentsError } = await supabase
            .from('payments')
            .select('amount, paid_date')
            .eq('owner_id', userId)
            .eq('status', 'paid')
            .gte('paid_date', startDate)
            .lte('paid_date', endDate);

        if (paymentsError) throw paymentsError;

        // 2. Fetch Expenses
        const { data: expenses, error: expensesError } = await supabase
            .from('expenses')
            .select('amount, date, category')
            .eq('owner_id', userId)
            .gte('date', startDate)
            .lte('date', endDate);

        if (expensesError) throw expensesError;

        // 2b. Fetch Maintenance Costs (Repairs)
        const { data: maintenance, error: maintenanceError } = await supabase
            .from('maintenance_requests')
            .select('actual_cost, completed_date, title')
            .eq('owner_id', userId)
            .not('actual_cost', 'is', null)
            .gte('completed_date', startDate)
            .lte('completed_date', endDate);

        if (maintenanceError) throw maintenanceError;

        // 3. Fetch Property Tax Deductions (mortgage interest, property tax, insurance)
        const { data: properties, error: propertiesError } = await supabase
            .from('properties')
            .select('annual_mortgage_interest, annual_property_tax, annual_insurance_premium')
            .eq('owner_id', userId);

        if (propertiesError) throw propertiesError;

        // 4. Calculate Totals
        const totalIncome = payments.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);

        const totalGeneralExpenses = expenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
        const totalMaintenanceRepairs = maintenance.reduce((sum, m) => sum + (parseFloat(m.actual_cost) || 0), 0);
        const totalExpenses = totalGeneralExpenses + totalMaintenanceRepairs;

        // Aggregate property-level tax deductions
        const props = Array.isArray(properties) ? properties : [];
        const totalMortgageInterest = props.reduce((sum, p) => sum + (parseFloat(p.annual_mortgage_interest) || 0), 0);
        const totalPropertyTax = props.reduce((sum, p) => sum + (parseFloat(p.annual_property_tax) || 0), 0);
        const totalInsurance = props.reduce((sum, p) => sum + (parseFloat(p.annual_insurance_premium) || 0), 0);

        // Calculate deductible expenses (all expenses + property-level deductions)
        const deductibleExpenses = totalExpenses + totalMortgageInterest + totalPropertyTax + totalInsurance;

        const taxableIncome = totalIncome - deductibleExpenses;

        const responseData = {
            year: targetYear,
            currency: 'USD',
            summary: {
                totalIncome,
                totalExpenses,
                totalGeneralExpenses,
                totalMaintenanceRepairs,
                deductibleExpenses,
                taxableIncome,
                totalMortgageInterest,
                totalPropertyTax,
                totalInsurance
            },
            breakdown: {
                incomeCount: payments.length,
                expenseCount: expenses.length,
                maintenanceCount: maintenance.length,
                propertyCount: props.length
            }
        };

        await cacheService.set(cacheKey, responseData);
        res.json(responseData);

    } catch (error) {
        console.error('Tax estimation error:', error);
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
