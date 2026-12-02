// All backend URLs in one place. Every call goes through the YARP gateway on the same origin.

const api = '/api';

export const ApiEndpoints = {
  auth: {
    register: `${api}/auth/register`,
    login: `${api}/auth/login`,
    refresh: `${api}/auth/refresh`,
    logout: `${api}/auth/logout`,
  },
  meals: {
    plans: `${api}/meals/plans`,
    foods: `${api}/meals/foods`,
    recipes: `${api}/meals/recipes`,
  },
  analytics: {
    goal: `${api}/analytics/goals/me`,
    planAdherence: `${api}/analytics/reports/plan-adherence`,
  },
};
