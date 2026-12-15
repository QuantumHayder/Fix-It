"""Page object built from the inspection. Every locator was checked on the real page."""
from playwright.sync_api import Page


class TargetPage:
    URL = "https://automationexercise.com"

    def __init__(self, page: Page):
        self.page = page

    def open(self):
        self.page.goto(self.URL)

    @property
    def website_for_automation_practice_link(self):
        # link "Website for automation practice" (element #19)
        return self.page.get_by_role("link", name="Website for automation practice", exact=True)

    @property
    def home_link(self):
        # link "Home" (element #20)
        return self.page.get_by_text("Home", exact=True)

    @property
    def products_link(self):
        # link "\ue8f8 Products" (element #21)
        return self.page.get_by_role("link", name="\ue8f8 Products", exact=True)

    @property
    def cart_link(self):
        # link "Cart" (element #22)
        return self.page.get_by_text("Cart", exact=True)

    @property
    def signup_login_link(self):
        # link "Signup / Login" (element #23)
        return self.page.get_by_text("Signup / Login", exact=True)

    @property
    def api_testing_link(self):
        # link "API Testing" (element #25)
        return self.page.get_by_text("API Testing", exact=True)

    @property
    def video_tutorials_link(self):
        # link "Video Tutorials" (element #26)
        return self.page.get_by_text("Video Tutorials", exact=True)

    @property
    def contact_us_link(self):
        # link "Contact us" (element #27)
        return self.page.get_by_text("Contact us", exact=True)

    @property
    def automation_practice_website_link(self):
        # link "Automation Practice Website" (element #28)
        return self.page.get_by_role("link", name="Automation Practice Website", exact=True)

    @property
    def test_cases_link(self):
        # link "Test Cases" (element #29)
        return self.page.get_by_role("link", name="Test Cases", exact=True)

    @property
    def test_cases_button(self):
        # button "Test Cases" (element #30)
        return self.page.get_by_role("button", name="Test Cases", exact=True)

    @property
    def apis_list_for_practice_link(self):
        # link "APIs list for practice" (element #31)
        return self.page.get_by_role("link", name="APIs list for practice", exact=True)

    @property
    def apis_list_for_practice_button(self):
        # button "APIs list for practice" (element #32)
        return self.page.get_by_role("button", name="APIs list for practice", exact=True)

    @property
    def software_testing_tutorials_link(self):
        # link "Software Testing Tutorials" (element #38)
        return self.page.get_by_role("link", name="Software Testing Tutorials", exact=True)

    @property
    def api_testing_tools_link(self):
        # link "API Testing Tools" (element #39)
        return self.page.get_by_role("link", name="API Testing Tools", exact=True)

    @property
    def automation_engineer_training_link(self):
        # link "Automation Engineer Training" (element #40)
        return self.page.get_by_role("link", name="Automation Engineer Training", exact=True)

    @property
    def qa_engineer_resources_link(self):
        # link "QA Engineer Resources" (element #41)
        return self.page.get_by_role("link", name="QA Engineer Resources", exact=True)

    @property
    def test_case_templates_link(self):
        # link "Test Case Templates" (element #42)
        return self.page.get_by_role("link", name="Test Case Templates", exact=True)

    @property
    def api_testing_practice_link(self):
        # link "API Testing Practice" (element #43)
        return self.page.get_by_role("link", name="API Testing Practice", exact=True)

    @property
    def source_robotics_link(self):
        # link "Source Robotics" (element #44)
        return self.page.get_by_role("link", name="Source Robotics", exact=True)

    @property
    def automation_exercise_platform_link(self):
        # link "Automation Exercise Platform" (element #45)
        return self.page.get_by_role("link", name="Automation Exercise Platform", exact=True)

    @property
    def element_5_h_m_link(self):
        # link "(5) H&M" (element #47)
        return self.page.get_by_role("link", name="(5) H&M", exact=True)

    @property
    def men_tshirt_link(self):
        # link "Men Tshirt" (element #55)
        return self.page.get_by_role("link", name="Men Tshirt", exact=True)

    @property
    def shop_t_shirts_link(self):
        # link "Shop T-Shirts" (element #56)
        return self.page.get_by_role("link", name="Shop T-Shirts", exact=True)

    @property
    def sleeveless_dress_link(self):
        # link "Sleeveless Dress" (element #58)
        return self.page.get_by_role("link", name="Sleeveless Dress", exact=True)

    @property
    def stylish_dress_link(self):
        # link "Stylish Dress" (element #60)
        return self.page.get_by_role("link", name="Stylish Dress", exact=True)

    @property
    def dress_pattern_design_link(self):
        # link "Dress Pattern Design" (element #61)
        return self.page.get_by_role("link", name="Dress Pattern Design", exact=True)

    @property
    def browse_clothing_link(self):
        # link "Browse Clothing" (element #73)
        return self.page.get_by_role("link", name="Browse Clothing", exact=True)

    @property
    def your_email_address_textbox(self):
        # textbox "Your email address" (element #96)
        return self.page.get_by_role("textbox", name="Your email address", exact=True)

    @property
    def subscribe_button(self):
        # button "subscribe" (element #97)
        return self.page.locator("#subscribe")

    @property
    def scrollup_link(self):
        # link "scrollUp" (element #98)
        return self.page.locator("#scrollUp")

    @property
    def go_to_shopping_options_for_automation_link(self):
        # link "Go to shopping options for Automation Practice Website" (element #99)
        return self.page.get_by_role("link", name="Go to shopping options for Automation Practice Website", exact=True)

    @property
    def close_shopping_anchor_button(self):
        # button "Close shopping anchor" (element #100)
        return self.page.get_by_role("button", name="Close shopping anchor", exact=True)
