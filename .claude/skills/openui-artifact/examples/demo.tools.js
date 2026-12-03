// Local "tools" for Query()/Mutation(): name -> async (args) => result. Runs in the viewer's browser.
window.OPENUI_TOOLS = {
  multiply: async ({ a, b }) => ({ value: (Number(a) || 0) * (Number(b) || 0) }),
};
