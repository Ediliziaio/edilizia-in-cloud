export default {
 test:{environment:'node',globals:true,include:['src/test/logic/actionPermissionsBom.test.ts']},
 resolve:{alias:{'@':new URL('../../src',import.meta.url).pathname}},
};
