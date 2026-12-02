// All backend URLs in one place. Every call goes through the YARP gateway on the same origin.

const api = '/api';

export const ApiEndpoints = {
  auth: {
    register: `${api}/auth/register`,
    login: `${api}/auth/login`,
    refresh: `${api}/auth/refresh`,
    logout: `${api}/auth/logout`,
    profile: `${api}/auth/profile`,
    groups: `${api}/auth/groups`,
  },
  meals: {
    plans: `${api}/meals/plans`,
    foods: `${api}/meals/foods`,
    recipes: `${api}/meals/recipes`,
    preferences: `${api}/meals/preferences`,
    shoppingList: `${api}/meals/shopping-list`,
  },
  analytics: {
    goal: `${api}/analytics/goals/me`,
    planAdherence: `${api}/analytics/reports/plan-adherence`,
    statsRange: `${api}/analytics/stats/range`,
    progress: `${api}/analytics/reports/progress`,
    habits: `${api}/analytics/reports/habits`,
    achievements: `${api}/analytics/achievements`,
  },
};
