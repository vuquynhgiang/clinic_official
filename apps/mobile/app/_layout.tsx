import { Stack } from "expo-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "../lib/theme";

const queryClient = new QueryClient();
export default function RootLayout() {
  return <QueryClientProvider client={queryClient}><ThemeProvider><Stack screenOptions={{ headerShown: false }} /></ThemeProvider></QueryClientProvider>;
}
