// Phone-only native modules (location, AMap SDK) do not exist on the server.
const no = () => {
  throw new Error("not available on the server");
};
export const searchPOI = no;
export const getCurrentPositionAsync = no;
export default {};
