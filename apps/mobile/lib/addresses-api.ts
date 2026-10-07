import { mobileFetch } from "./api";

export type AddressOption = { id: string; code: string; name: string };
export type AddressListResponse = { items: AddressOption[] };

export function listProvinces() {
  return mobileFetch<AddressListResponse>("/api/addresses/provinces");
}

export function listWardsForProvince(provinceId: string) {
  return mobileFetch<AddressListResponse>(`/api/addresses/provinces/${provinceId}/wards`);
}
