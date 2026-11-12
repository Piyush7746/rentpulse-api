const superagent = require('superagent');

const TARGET_URL = 'http://localhost:3001';
const CONCURRENT_USERS = 200;
const TEST_ACCOUNT = {
    email: 'test@example.com',
    password: 'password123'
};

async function runLoadTest() {
    console.log(`Starting load test: simulating ${CONCURRENT_USERS} concurrent logins...`);

    const startTime = Date.now();
    const results = {
        success: 0,
        failure: 0,
        latencies: []
    };

    const runUserSession = async (id) => {
        const sessionStart = Date.now();
        try {
            // 1. Signin (Correct endpoint is /signin)
            const loginRes = await superagent
                .post(`${TARGET_URL}/api/auth/signin`)
                .send(TEST_ACCOUNT)
                .timeout(15000);

            const sessionData = loginRes.body.session || loginRes.body.data?.session;
            const token = sessionData?.access_token;
            const user = loginRes.body.user || loginRes.body.data?.user;
            const userId = user?.id;

            if (token && userId) {
                // 2. Fetch properties
                await superagent
                    .get(`${TARGET_URL}/api/properties?userId=${userId}`)
                    .set('Authorization', `Bearer ${token}`)
                    .timeout(15000);

                // 3. Fetch leases
                await superagent
                    .get(`${TARGET_URL}/api/leases?userId=${userId}`)
                    .set('Authorization', `Bearer ${token}`)
                    .timeout(15000);
            } else {
                throw new Error('Login response missing session or user data');
            }

            const latency = Date.now() - sessionStart;
            results.success++;
            results.latencies.push(latency);
        } catch (error) {
            results.failure++;
            if (results.failure <= 10) {
                console.error(`User ${id} failed: ${error.message}${error.response ? ' (Status: ' + error.response.status + ')' : ''}`);
                if (error.response && error.response.body) {
                    console.error(`Error body: ${JSON.stringify(error.response.body)}`);
                }
            }
        }
    };

    // Fire all requests concurrently
    const userSessions = Array.from({ length: CONCURRENT_USERS }, (_, i) => runUserSession(i));
    await Promise.all(userSessions);

    const totalDuration = Date.now() - startTime;
    const avgLatency = results.latencies.reduce((a, b) => a + b, 0) / results.latencies.length || 0;
    const maxLatency = Math.max(...results.latencies, 0);
    const minLatency = Math.min(...results.latencies, 0);

    console.log('\n--- Load Test Results ---');
    console.log(`Total Concurrent Users: ${CONCURRENT_USERS}`);
    console.log(`Total Duration: ${totalDuration}ms`);
    console.log(`Successful Sessions: ${results.success}`);
    console.log(`Failed Sessions: ${results.failure}`);
    console.log(`Average Session Latency: ${avgLatency.toFixed(2)}ms`);
    console.log(`Max Session Latency: ${maxLatency}ms`);
    console.log(`Min Session Latency: ${minLatency}ms`);
    console.log(`Throughput: ${(results.success / (totalDuration / 1000)).toFixed(2)} sessions/sec`);
    console.log('-------------------------\n');

    if (results.failure > (CONCURRENT_USERS * 0.1)) { // Allow 10% failure for local dev variability
        process.exit(1);
    }
}

runLoadTest().catch(err => {
    console.error('Initial error:', err);
    process.exit(1);
});
