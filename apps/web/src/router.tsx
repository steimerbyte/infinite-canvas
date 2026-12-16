import { lazy, Suspense, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { PluginPageView } from "@infinite-canvas/workbench/components/plugins/plugin-contributions";
import { createBrowserRouter, Outlet } from "react-router-dom";

import { AnalyticsTracker } from "@/components/layout/analytics-tracker";
import UserLayout from "@infinite-canvas/workbench/layouts/user-layout";
import NotFound from "@infinite-canvas/workbench/pages/not-found";

const AssetsPage = lazy(() => import("@infinite-canvas/workbench/pages/assets"));
const CanvasPage = lazy(() => import("@infinite-canvas/workbench/pages/canvas"));
const CanvasProjectPage = lazy(() => import("@infinite-canvas/workbench/pages/canvas/project"));
const CreatePage = lazy(() => import("@infinite-canvas/workbench/pages/create"));
const CreateHistoryPage = lazy(() => import("@infinite-canvas/workbench/pages/create/history"));
const HomePage = lazy(() => import("@infinite-canvas/workbench/pages/home"));
const PromptsPage = lazy(() => import("@infinite-canvas/workbench/pages/prompts"));

const fallback = <div role="status" aria-label="Loading page" className="grid h-full place-items-center"><LoaderCircle aria-hidden className="size-5 animate-spin text-muted-foreground" /></div>;

function page(element: ReactNode) {
    return <Suspense fallback={fallback}>{element}</Suspense>;
}

export const router = createBrowserRouter([
    {
        element: (
            <UserLayout>
                <AnalyticsTracker />
                <Outlet />
            </UserLayout>
        ),
        children: [
            { path: "/extensions/:pageId", element: <PluginPageView /> },
            { path: "/", element: page(<HomePage />) },
            { path: "/create/history", element: page(<CreateHistoryPage />) },
            { path: "/create", element: page(<CreatePage />) },
            { path: "/assets", element: page(<AssetsPage />) },
            { path: "/prompts", element: page(<PromptsPage />) },
            { path: "/canvas", element: page(<CanvasPage />) },
            { path: "/canvas/:id", element: page(<CanvasProjectPage />) },
            { path: "*", element: <NotFound /> },
        ],
    },
]);
